"""Builds data/airports.json: airports plus the land distance between nearby ones.

    pip install numpy pillow scikit-image
    python scripts/build_airports.py airports.csv land-10m.json

airports.csv  : OurAirports (public domain)
land-10m.json : npm package "world-atlas" (Natural Earth, public domain)

Distances are found by walking a ~3 km land/sea grid, so airports with sea between
them (Bari-Tirana, Barcelona-Palma) are not treated as a possible bus ride.
"""
import csv, json, math, sys
from multiprocessing import get_context
import numpy as np
from PIL import Image, ImageDraw
from skimage.graph import MCP_Geometric

STEP, W, E_, S, N = 0.03, -32, 46, 27, 72
MAX_KM = 400
EXTRA = {'MA', 'TR', 'TN', 'IL', 'JO', 'CY', 'GE', 'AM'}
SKIP = {'RU', 'BY', 'UA'}
# road links the coastline data shows as sea
BRIDGES = [((12.63, 55.62), (13.03, 55.57)),   # Oresund
           ((10.80, 55.31), (11.13, 55.35)),   # Great Belt
           ((9.70, 55.50), (9.78, 55.51)),     # Little Belt
           ((11.80, 54.95), (11.97, 55.02)),   # Falster-Zealand
           ((28.95, 41.05), (29.08, 41.04)),   # Bosphorus
           ((23.58, 38.45), (23.62, 38.46))]   # Evia
# islands close enough to the mainland for the grid to join them; only ferries go there
ISLANDS = {'CFU', 'JTR', 'JMK', 'KGS', 'SMI', 'MJT', 'JKH', 'RHO', 'ZTH', 'EFL', 'JSI',
           'BWK', 'LSI', 'KOI', 'KZS'}

NAMES = {'STN': 'London Stansted', 'LTN': 'London Luton', 'LGW': 'London Gatwick', 'LHR': 'London Heathrow',
         'LCY': 'London City', 'SEN': 'London Southend', 'CRL': 'Brussels Charleroi', 'BRU': 'Brussels',
         'BGY': 'Milan Bergamo', 'MXP': 'Milan Malpensa', 'LIN': 'Milan Linate', 'HHN': 'Frankfurt Hahn',
         'NYO': 'Stockholm Skavsta', 'ARN': 'Stockholm Arlanda', 'BVA': 'Paris Beauvais', 'CDG': 'Paris CDG',
         'ORY': 'Paris Orly', 'WMI': 'Warsaw Modlin', 'WAW': 'Warsaw', 'VCE': 'Venice', 'TSF': 'Venice Treviso',
         'EMA': 'East Midlands', 'RMU': 'Murcia', 'CGN': 'Cologne', 'CIA': 'Rome Ciampino', 'FCO': 'Rome Fiumicino',
         'NRN': 'Düsseldorf Weeze', 'MLA': 'Malta', 'FMM': 'Memmingen', 'TRF': 'Oslo Torp', 'OSL': 'Oslo', 'KRK': 'Kraków', 'NAP': 'Naples', 'NOC': 'Knock', 'KIR': 'Kerry',
         'LCG': 'A Coruña', 'BUD': 'Budapest', 'OTP': 'Bucharest', 'SOF': 'Sofia', 'CPH': 'Copenhagen', 'PRG': 'Prague', 'VRN': 'Verona', 'TRS': 'Trieste',
         'EDI': 'Edinburgh', 'MRS': 'Marseille', 'TLS': 'Toulouse', 'TRN': 'Turin', 'TIA': 'Tirana', 'ZAG': 'Zagreb',
         'ATH': 'Athens', 'FEZ': 'Fez', 'FNC': 'Madeira', 'TFS': 'Tenerife South', 'TFN': 'Tenerife North',
         'LPA': 'Gran Canaria', 'ACE': 'Lanzarote', 'FUE': 'Fuerteventura', 'XRY': 'Jerez', 'PMI': 'Mallorca',
         'BFS': 'Belfast International', 'BHD': 'Belfast City', 'LBA': 'Leeds Bradford', 'NCL': 'Newcastle',
         'BHX': 'Birmingham', 'MME': 'Teesside', 'BOH': 'Bournemouth', 'PIK': 'Glasgow Prestwick', 'GLA': 'Glasgow',
         'BRS': 'Bristol', 'MAN': 'Manchester', 'LDY': 'Derry', 'CWL': 'Cardiff', 'EXT': 'Exeter', 'NQY': 'Newquay',
         'LYS': 'Lyon', 'LIL': 'Lille', 'RNS': 'Rennes', 'ETZ': 'Metz', 'TLN': 'Toulon', 'BSL': 'Basel', 'RZE': 'Rzeszów',
         'SZY': 'Olsztyn', 'SZZ': 'Szczecin', 'IEG': 'Zielona Góra', 'AOI': 'Ancona', 'FLR': 'Florence', 'GOA': 'Genoa',
         'SUF': 'Lamezia', 'VBS': 'Brescia', 'CRV': 'Crotone', 'CUF': 'Cuneo', 'CFU': 'Corfu', 'CHQ': 'Chania',
         'OVD': 'Asturias', 'EAS': 'San Sebastián', 'VIT': 'Vitoria', 'LEN': 'León', 'MAH': 'Menorca',
         'FKB': 'Karlsruhe', 'LEJ': 'Leipzig', 'RLG': 'Rostock', 'PAD': 'Paderborn', 'KSF': 'Kassel', 'FMO': 'Münster',
         'HAJ': 'Hanover', 'GOT': 'Gothenburg', 'VST': 'Västerås', 'BMA': 'Stockholm Bromma', 'PDL': 'Azores Ponta Delgada',
         'TER': 'Azores Terceira', 'OSR': 'Ostrava'}

def km(a, b):
    p, q = math.radians(a['lat']), math.radians(b['lat'])
    h = math.sin((q-p)/2)**2 + math.cos(p)*math.cos(q)*math.sin(math.radians(b['lon']-a['lon'])/2)**2
    return 12742*math.asin(math.sqrt(h))

def grid(path):
    t = json.load(open(path)); sx, sy = t['transform']['scale']; tx, ty = t['transform']['translate']
    arcs = []
    for arc in t['arcs']:
        x = y = 0; pts = []
        for dx, dy in arc:
            x += dx; y += dy; pts.append((x*sx+tx, y*sy+ty))
        arcs.append(pts)
    img = Image.new('1', (int((E_-W)/STEP), int((N-S)/STEP))); d = ImageDraw.Draw(img)
    px = lambda p: ((p[0]-W)/STEP, (N-p[1])/STEP)
    geoms = [g for o in t['objects'].values() for g in o.get('geometries', [o])]
    for g in geoms:
        for poly in (g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]):
            for i, ring in enumerate(poly):
                pts = [p for a in ring for p in (arcs[a] if a >= 0 else arcs[~a][::-1])]
                xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
                if max(xs) < W or min(xs) > E_ or max(ys) < S or min(ys) > N: continue
                d.polygon([px(p) for p in pts], fill=0 if i else 1)
    for a, b in BRIDGES: d.line([px(a), px(b)], fill=1, width=2)
    return np.array(img)

def setup(land, air):
    global LAND, AIR
    LAND, AIR = land, air

def cell(a): return int((N-a['lat'])/STEP), int((a['lon']-W)/STEP)

def neighbours(code):
    land, air, a, near = LAND, AIR, AIR[code], {}
    close = [b for b in air if b != code and b not in ISLANDS and km(a, air[b]) <= MAX_KM]
    if code in ISLANDS or not close: return code, near
    r0, c0 = cell(a); rr = int(5/STEP); cr = int(min(12, 6/math.cos(math.radians(a['lat'])))/STEP)
    r1, c1 = max(0, r0-rr), max(0, c0-cr)
    sub = land[r1:r0+rr, c1:c0+cr].copy()
    for x in [a]+[air[b] for b in close]:          # coastal runways
        r, c = cell(x); sub[max(0, r-r1-1):r-r1+2, max(0, c-c1-1):c-c1+2] = True
    cos = math.cos(math.radians(a['lat']))
    dist, _ = MCP_Geometric(np.where(sub, 1.0, -1), sampling=(STEP*111.2, STEP*111.2*cos)).find_costs([(r0-r1, c0-c1)])
    for b in close:
        r, c = cell(air[b]); r -= r1; c -= c1
        if 0 <= r < sub.shape[0] and 0 <= c < sub.shape[1] and np.isfinite(dist[r, c]):
            direct = km(a, air[b])
            if dist[r, c] < max(60, direct*2): near[b] = [round(direct), round(max(direct, dist[r, c]))]
    return code, near

def main(csv_path, land_path):
    land = grid(land_path); air = {}
    for r in csv.DictReader(open(csv_path, encoding='utf8')):
        c = r['iso_country']
        if not r['iata_code'] or r['scheduled_service'] != 'yes' or c in SKIP: continue
        if r['type'] not in ('large_airport', 'medium_airport'): continue
        if r['continent'] != 'EU' and c not in EXTRA | {'ES', 'PT'}: continue   # ES, PT: Canaries, Madeira
        air[r['iata_code']] = dict(name=r['name'], city=NAMES.get(r['iata_code']) or (r['municipality'] or r['name']).split(' (')[0].split(',')[0].split('/')[0],
            country=c, lat=round(float(r['latitude_deg']), 4), lon=round(float(r['longitude_deg']), 4), near={})
    with get_context('fork').Pool(initializer=setup, initargs=(land, air)) as pool:
        for code, near in pool.imap_unordered(neighbours, air, chunksize=8): air[code]['near'] = near
    for a, x in air.items():                      # grid rounding can differ by direction
        x['near'] = {b: [v[0], min(v[1], air[b]['near'][a][1])] for b, v in x['near'].items() if a in air[b]['near']}
    json.dump(air, open('data/airports.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    print(len(air), 'airports')
    for x in ['BRI TIA', 'BCN PMI', 'OPO SCQ', 'SVQ AGP', 'BLQ PSA', 'AOI ZAD', 'HEL TLL', 'CPH MMX', 'CTA PMO',
                 'STN DUB', 'BVA CRL', 'LGW BVA', 'TNG AGP', 'KRK KTW', 'TSF TRS', 'BFS DUB', 'CTA SUF', 'CFU TIA', 'BGY TRN', 'NAP BRI', 'BLL CPH', 'IST SAW', 'ACE FUE']:
        x, y = x.split()
        print(x, y, air.get(x, {}).get('near', {}).get(y))

main(*sys.argv[1:])
