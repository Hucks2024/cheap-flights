"""Tidies the Apple upload secrets and explains problems without printing any of them.

Reads KEY, KEY_ID, ISSUER and TEAM from the environment; writes the key file named in argv[1].
"""
import base64, os, re, subprocess, sys

problems = []
raw = os.environ.get('KEY', '').replace('\\n', '\n')
body = re.sub(r'[-\u2010-\u2015\u2212]{2,}\s*(BEGIN|END)[A-Z ]*[-\u2010-\u2015\u2212]{2,}', '', raw)   # phones can turn -- into a dash
body = re.sub(r'\s', '', body)
if re.fullmatch(r'[A-Z0-9]{10}', body): problems.append('ASC_KEY holds a short ID, not the text of the .p8 file.')
elif re.fullmatch(r'[0-9a-fA-F-]{36}', body): problems.append('ASC_KEY holds the Issuer ID, not the text of the .p8 file.')
elif re.search(r'[^A-Za-z0-9+/=]', body): problems.append('ASC_KEY has characters that do not belong in a key. Copy the text of the .p8 file again.')
elif not 180 <= len(body) <= 260: problems.append(f'ASC_KEY has {len(body)} characters of key text; about 200 are expected. Some of it is missing or extra.')
else:
    pem = '-----BEGIN PRIVATE KEY-----\n' + '\n'.join(re.findall('.{1,64}', body)) + '\n-----END PRIVATE KEY-----\n'
    with open(os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: f.write(pem)
    if subprocess.run(['openssl', 'pkey', '-in', sys.argv[1], '-noout'], capture_output=True).returncode:
        problems.append('ASC_KEY is the right length but is not a working key. Copy the text of the .p8 file again.')
for name, env, shape, what in [
    ('ASC_KEY_ID', 'KEY_ID', r'[A-Z0-9]{8,14}', 'a short code of capitals and numbers'),
    ('ASC_ISSUER_ID', 'ISSUER', r'[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}', 'a long code with four dashes'),
    ('APPLE_TEAM_ID', 'TEAM', r'[A-Z0-9]{10}', '10 capitals and numbers')]:
    if not re.fullmatch(shape, os.environ.get(env, '').strip()): problems.append(f'{name} should be {what}.')
if os.environ.get('KEY_ID', '').strip() == os.environ.get('TEAM', '').strip(): problems.append('ASC_KEY_ID and APPLE_TEAM_ID are the same; they should differ.')
for p in problems: print(f'::error::{p}')
sys.exit(bool(problems))
