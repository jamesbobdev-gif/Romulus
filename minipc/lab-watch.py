#!/usr/bin/env python3
"""Lab watch for the mini PC: every few minutes (lab-watch.timer) it checks the box and the devices around it,
and when something goes wrong, or comes back, it sends a Romulus notification to your phone.

It checks: the local model (Ollama), the Romulus worker service (running, one copy, not restarting over and over),
free disk and memory, and, optionally, that some devices are online in Tailscale. A problem has to show on two
checks in a row before it alerts, so a blip doesn't wake you; each problem alerts once, and again when it clears.

The notification goes through Romulus's own push (supabase/functions/push, renderer/js/push.js): sealed with a key
made from your sync key exactly as the app does it, so the server and Firebase only carry ciphertext. It reads the
sync settings of the Romulus worker on this box (~/.config/Romulus/config.json, secrets opened with config.key,
main/store.js) and never writes them. Reading only: it changes nothing on the box.

Needs python3 with the cryptography package (Ubuntu: python3-cryptography).
Options in ~/.config/lab-watch.json (all optional):
  {"devices": ["laptop-hostname"],   Tailscale machine names to watch (case doesn't matter)
   "disk_free_pct": 10, "mem_free_pct": 5}
Run by hand: lab-watch.py (one check, prints what it sees), lab-watch.py --test (sends a test notification).
Install: see the top of minipc/lab-watch.service. """
import base64, hashlib, json, os, re, subprocess, sys, time, urllib.request

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

HOME = os.path.expanduser('~')
ROMULUS_DIR = os.path.join(HOME, '.config', 'Romulus')
OPTIONS = os.path.join(HOME, '.config', 'lab-watch.json')
STATE = os.path.join(HOME, '.local', 'state', 'lab-watch.json')
RESTARTS_TOO_MANY = 3  # service restarts between two checks that count as a problem


# ── Romulus's sync settings and its push sealing (renderer/js/push.js, renderer/js/sync-crypto.js) ──

def open_secret(v, key_file_bytes):
    """A config value: plain, or 'enc:v2:' + base64(iv 12, tag 16, text) under AES-256-GCM (main/store.js)."""
    if not isinstance(v, str) or not v.startswith('enc:'):
        return v
    if not v.startswith('enc:v2:') or not key_file_bytes:
        raise ValueError('a secret this script cannot open (only enc:v2 with config.key)')
    b = base64.b64decode(v[7:])
    return AESGCM(key_file_bytes).decrypt(b[:12], b[28:] + b[12:28], None).decode()


def hkdf(ikm, salt, info, n):
    return HKDF(hashes.SHA256(), n, salt.encode(), info.encode()).derive(ikm.encode())


def v2_row_key(base):
    pre = re.match(r'^tk_(?:(?:work|agent|school)_)?', base).group(0)
    return pre + base64.urlsafe_b64encode(hkdf(base[len(pre):], 'romulus-sync-v2', 'lookup', 24)).decode().rstrip('=')


def push_settings(romulus_dir=ROMULUS_DIR):
    """→ {url, key, pass, account, push_key} for the personal lists, the ones the phone signs up under."""
    cfg = json.load(open(os.path.join(romulus_dir, 'config.json')))
    try:
        kf = base64.b64decode(open(os.path.join(romulus_dir, 'config.key')).read().strip())
    except OSError:
        kf = None
    sync = cfg.get('sync') or {}
    p = sync.get('personal') or sync.get('agent')
    if not p or not p.get('url') or not p.get('key') or not p.get('syncKey'):
        raise ValueError('Romulus on this box has no sync set up')
    base = re.sub(r':[a-z-]+$', '', open_secret(p['syncKey'], kf))
    return {
        'url': p['url'].rstrip('/'),
        'key': open_secret(p['key'], kf),
        'pass': open_secret(p.get('pass') or '', kf),
        'account': v2_row_key(base) if p.get('v2') else base,
        'push_key': hkdf(base, 'romulus-push-v1', 'push', 32),
    }


def seal(push_key, obj):
    """{iv, ct} in base64, the GCM tag at the end of ct: what pushOpen in push.js and Push.java open."""
    iv = os.urandom(12)
    return {'iv': base64.b64encode(iv).decode(),
            'ct': base64.b64encode(AESGCM(push_key).encrypt(iv, json.dumps(obj).encode(), None)).decode()}


def payload(title, note, now_ms):
    # the shape pushPayload makes; 'done' shows it as news, not a question. The id is no task's, so a reply is dropped.
    return {'v': 1, 'id': 'lab-watch', 'title': title[:120], 'note': note[:600], 'st': 'done', 'at': now_ms}


def send(s, title, note):
    body = json.dumps({'account': s['account'], 'env': seal(s['push_key'], payload(title, note, int(time.time() * 1000)))}).encode()
    h = {'apikey': s['key'], 'Authorization': 'Bearer ' + s['key'], 'Content-Type': 'application/json'}
    if s['pass']:
        h['x-romulus-pass'] = s['pass']
    req = urllib.request.Request(s['url'] + '/functions/v1/push', data=body, headers=h, method='POST')
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode() or '{}')


# ── the checks: each → (ok, what it says) ──

def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout.strip()


def check_ollama():
    try:
        urllib.request.urlopen('http://127.0.0.1:11434/api/version', timeout=5).read()
        return True, 'the local model (Ollama) answers'
    except Exception:
        return False, 'the local model (Ollama) is not answering'


def check_worker(prev_restarts):
    active = run(['systemctl', '--user', 'is-active', 'romulus.service'])
    restarts = int(run(['systemctl', '--user', 'show', 'romulus.service', '-p', 'NRestarts', '--value']) or 0)
    copies = len([l for l in run(['pgrep', '-fa', 'romulus --no-sandbox']).splitlines()
                  if '/tmp/.mount_Romulu' in l and '--type=' not in l])
    looping = prev_restarts is not None and restarts - prev_restarts >= RESTARTS_TOO_MANY
    if active != 'active':
        return False, 'the Romulus worker is ' + (active or 'not running'), restarts
    if looping:
        return False, 'the Romulus worker keeps restarting (%d times since the last check)' % (restarts - prev_restarts), restarts
    if copies > 1:
        return False, '%d copies of Romulus are running; only one can take local tasks' % copies, restarts
    return True, 'the Romulus worker is running', restarts


def check_disk(min_pct):
    st = os.statvfs('/')
    pct = 100 * st.f_bavail / st.f_blocks
    return pct >= min_pct, 'disk: %d%% free' % pct


def check_memory(min_pct):
    m = dict(re.findall(r'^(\w+):\s+(\d+)', open('/proc/meminfo').read(), re.M))
    pct = 100 * int(m['MemAvailable']) / int(m['MemTotal'])
    return pct >= min_pct, 'memory: %d%% free' % pct


def check_devices(names):
    if not names:  # none to watch: a box without Tailscale has nothing to ask
        return {}
    try:
        peers = json.loads(run(['tailscale', 'status', '--json']) or '{}').get('Peer') or {}
    except (OSError, subprocess.SubprocessError, ValueError):
        return {n: (False, n + ': Tailscale status unreadable') for n in names}
    seen = {(p.get('HostName') or '').lower(): bool(p.get('Online')) for p in peers.values()}
    out = {}
    for n in names:
        on = seen.get(n.lower())
        out[n] = (bool(on), n + (' is online' if on else ' is offline' if on is False else ' is not on the tailnet'))
    return out


# ── what to send: a problem alerts after two bad checks in a row, once, and again when it clears ──

def decide(prev, now):
    """prev/now: {check: {'ok': bool, 'say': str, 'bad': n bad in a row, 'told': bool}} → (new state, messages)."""
    state, msgs = {}, []
    for k, (ok, say) in now.items():
        p = prev.get(k) or {}
        bad = 0 if ok else p.get('bad', 0) + 1
        told = p.get('told', False)
        if not ok and bad >= 2 and not told:
            msgs.append(('Lab: ' + say, 'Seen on two checks in a row on the mini PC.'))
            told = True
        elif ok and told:
            msgs.append(('Lab: back to normal', say))
            told = False
        state[k] = {'ok': ok, 'say': say, 'bad': bad, 'told': told}
    return state, msgs


def main(argv):
    opts = {}
    if os.path.exists(OPTIONS):
        opts = json.load(open(OPTIONS))
    if '--test' in argv:
        r = send(push_settings(), 'Lab watch: test', 'If you can read this on your phone, lab alerts reach you.')
        print('test sent:', r)
        return 0 if r.get('sent') else 1
    try:
        prev = json.load(open(STATE))
    except (OSError, ValueError):
        prev = {}
    checks = {}
    checks['ollama'] = check_ollama()
    ok, say, restarts = check_worker(prev.get('_restarts'))
    checks['worker'] = (ok, say)
    checks['disk'] = check_disk(opts.get('disk_free_pct', 10))
    checks['memory'] = check_memory(opts.get('mem_free_pct', 5))
    for n, r in check_devices(opts.get('devices') or []).items():
        checks['device:' + n.lower()] = r
    state, msgs = decide({k: v for k, v in prev.items() if not k.startswith('_')}, checks)
    for k, v in state.items():
        print(('ok   ' if v['ok'] else 'BAD  ') + v['say'])
    sent_ok = True
    for title, note in msgs:
        try:
            r = send(push_settings(), title, note)
            print('notified:', title, r)
            sent_ok = sent_ok and bool(r.get('ok'))
        except Exception as e:
            print('could not notify:', title, '-', e)
            sent_ok = False
    if not sent_ok:  # try again next time: forget that these were told
        for title, _ in msgs:
            for v in state.values():
                if title.endswith(v['say']):
                    v['told'] = False
    state['_restarts'] = restarts
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    with open(STATE + '.new', 'w') as f:
        json.dump(state, f)
    os.replace(STATE + '.new', STATE)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
