#!/usr/bin/env python3
"""Prueba qué instancias públicas de Piped/Invidious dan audio real desde ESTE servidor.
Uso (en el VPS, fuera de Docker):  python3 probe-alt.py
No necesita claves ni cookies."""
import json, sys, time, urllib.request, concurrent.futures as cf

VIDS = ["dQw4w9WgXcQ", "kJQP7kiw5Fk", "60ItHLz5WEA"]  # canciones de prueba
UA = {"User-Agent": "Mozilla/5.0"}

def get(url, timeout=12, rng=None):
    h = dict(UA)
    if rng: h["Range"] = rng
    return urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=timeout)

def jget(url, timeout=12):
    return json.load(get(url, timeout))

def piped_list():
    for u in ("https://piped-instances.kavin.rocks/", "https://raw.githubusercontent.com/TeamPiped/documentation/refs/heads/main/content/docs/public-instances/index.md"):
        try:
            if u.endswith(".md"):
                import re
                t = get(u, 20).read().decode()
                return list(dict.fromkeys(m.rstrip("/") for m in re.findall(r"https://pipedapi[\w.\-]*/?", t)))[:40]
            return [i["api_url"].rstrip("/") for i in json.load(get(u, 25))][:40]
        except Exception as e:
            print("lista de Piped falló en", u, "->", e)
    return []

def inv_list():
    try:
        d = json.load(get("https://api.invidious.io/instances.json?sort_by=health", 25))
        r = [x[1]["uri"].rstrip("/") for x in d if x[1].get("api") and x[1].get("type") == "https"][:30]
        print("Invidious: lista con", len(d), "instancias,", len(r), "con API")
        return r
    except Exception as e:
        print("lista de Invidious falló ->", e); return []

def check_audio(url):
    r = get(url, 15, "bytes=0-65535")
    data = r.read(65536)
    return len(data) >= 20000

def test_piped(base):
    ok = 0; t0 = time.time()
    for v in VIDS:
        try:
            d = jget(f"{base}/streams/{v}")
            a = sorted([s for s in d.get("audioStreams", []) if s.get("url")], key=lambda s: -s.get("bitrate", 0))
            if a and check_audio(a[0]["url"]): ok += 1
        except Exception:
            pass
    return ("piped", base, ok, round((time.time() - t0) / len(VIDS), 1))

def test_inv(base):
    ok = 0; t0 = time.time()
    for v in VIDS:
        try:
            d = jget(f"{base}/api/v1/videos/{v}?local=true")
            a = sorted([s for s in d.get("adaptiveFormats", []) if str(s.get("type", "")).startswith("audio") and s.get("url")], key=lambda s: -int(s.get("bitrate", 0)))
            if a:
                u = a[0]["url"]
                if u.startswith("/"): u = base + u
                if check_audio(u): ok += 1
        except Exception:
            pass
    return ("invidious", base, ok, round((time.time() - t0) / len(VIDS), 1))

jobs = [(test_piped, b) for b in piped_list()] + [(test_inv, b) for b in inv_list()]
print("Salida a internet general:", end=" ")
try:
    print(get("https://www.cloudflare.com/cdn-cgi/trace", 10).read().decode().split("ip=")[1].split()[0][:0] + "OK")
except Exception as e:
    print("FALLA", e)
print(f"Probando {len(jobs)} instancias (tarda ~1 min)…")
res = []
with cf.ThreadPoolExecutor(10) as ex:
    for f in cf.as_completed([ex.submit(fn, b) for fn, b in jobs]):
        res.append(f.result())
res.sort(key=lambda r: (-r[2], r[3]))
good = [r for r in res if r[2] > 0]
for kind, base, ok, t in good:
    print(f"{ok}/{len(VIDS)}  {t:>5}s/canción  {kind:9} {base}")
print(f"\nFuncionan {len(good)} de {len(res)} instancias.")
