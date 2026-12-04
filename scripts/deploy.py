import base64, json, os, sys, urllib.request

ACCOUNT = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "882acec67762c4c0217dad43df9ac450")
TOKEN = os.environ["CLOUDFLARE_API_TOKEN"]
NAME = os.environ.get("WORKER_NAME", "dragon-phoenix")
HOSTNAME = os.environ.get("WORKER_HOSTNAME", "dpc.hiweny.kdns.fr")
ZONE = os.environ.get("CF_ZONE_ID", "cc02617b3e698b285453845d89498957")
API = "https://api.cloudflare.com/client/v4"


def req(method, path, data=None, raw=None, ctype=None):
    h = {"Authorization": f"Bearer {TOKEN}"}
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h["Content-Type"] = "application/json"
    elif raw is not None:
        body = raw
        h["Content-Type"] = ctype
    r = urllib.request.Request(API + path, data=body, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            txt = resp.read().decode()
            if not txt.strip():
                return {"success": True, "status": resp.status}
            try:
                return json.loads(txt)
            except Exception:
                return {"success": True, "status": resp.status, "text": txt[:200]}
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except Exception:
            return {"success": False, "status": e.code}


def multipart(fields):
    b = "----cfboundary9x2"
    out = b""
    for name, filename, content, ct in fields:
        out += f"--{b}\r\n".encode()
        if filename:
            out += f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode()
            out += f"Content-Type: {ct}\r\n\r\n".encode()
        else:
            out += f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode()
        out += content if isinstance(content, bytes) else content.encode()
        out += b"\r\n"
    out += f"--{b}--\r\n".encode()
    return out, f"multipart/form-data; boundary={b}"


def upload(js, with_migration):
    meta = {
        "main_module": "index.js",
        "compatibility_date": "2026-01-01",
        "bindings": [{"type": "durable_object_namespace", "name": "ROOMS", "class_name": "Room"}],
    }
    if with_migration:
        meta["migrations"] = {"new_tag": "v1", "new_sqlite_classes": ["Room"]}
    body, ct = multipart([
        ("metadata", None, json.dumps(meta), "application/json"),
        ("index.js", "index.js", js, "application/javascript+module"),
    ])
    return req("PUT", f"/accounts/{ACCOUNT}/workers/scripts/{NAME}", raw=body, ctype=ct)


def main():
    js = open("server/worker.js", "rb").read()
    r = upload(js, False)
    if not r.get("success"):
        err = str(r.get("errors"))
        print("首次上传未成功：", err[:300])
        if "migration" in err or "class" in err or "10021" in err or "10079" in err:
            r = upload(js, True)
    print("upload:", r.get("success"), r.get("errors"))
    if not r.get("success"):
        sys.exit(1)
    d = req("PUT", f"/accounts/{ACCOUNT}/workers/domains", {
        "environment": "production", "hostname": HOSTNAME, "service": NAME, "zone_id": ZONE,
    })
    print("domain:", d.get("success"), (d.get("errors") or [])[:1])


if __name__ == "__main__":
    main()
