import asyncio, json, sys, time
import websockets

BASE = "wss://dpc.hiweny.kdns.fr/ws"
CODE = sys.argv[1] if len(sys.argv) > 1 else "T" + str(int(time.time()))[-5:]


class Client:
    def __init__(self, name, pid):
        self.name, self.pid = name, pid
        self.msgs = []
        self.ws = None

    async def connect(self, mode="phoenix"):
        self.ws = await websockets.connect(
            f"{BASE}?code={CODE}&pid={self.pid}&name={self.name}&mode={mode}",
            additional_headers={"User-Agent": "dpc-test/1.0"},
        )
        asyncio.create_task(self._reader())
        await self.wait("init", 10)
        return self

    async def _reader(self):
        try:
            async for raw in self.ws:
                try:
                    self.msgs.append(json.loads(raw))
                except Exception:
                    pass
        except Exception:
            pass

    async def send(self, obj):
        await self.ws.send(json.dumps(obj))

    def take(self, t=None):
        out = [m for m in self.msgs if t is None or m.get("t") == t]
        self.msgs = [m for m in self.msgs if t is not None and m.get("t") != t]
        return out

    def last(self, t):
        for m in reversed(self.msgs):
            if m.get("t") == t:
                return m
        return None

    async def wait(self, t, timeout=6.0):
        end = time.time() + timeout
        while time.time() < end:
            m = self.last(t)
            if m is not None:
                return m
            await asyncio.sleep(0.1)
        return None


async def main():
    print("code =", CODE)
    a = await Client("甲", "pa").connect()
    print("A you:", (a.last("init") or {}).get("you"))
    b = await Client("乙", "pb").connect()
    print("B you:", (b.last("init") or {}).get("you"))
    await asyncio.sleep(0.5)
    st = b.last("state")
    print("status:", st["room"]["status"], "players:", st["room"]["players"])

    a.take("state"); b.take("state")
    await a.send({"t": "move", "move": {"type": "place", "node": "0,1"}})
    sa = await a.wait("state"); sb = await b.wait("state")
    print("A move -> current:", sa["game"]["current"], "seq:", sa["seq"])
    print("B sees -> current:", sb["game"]["current"], "board:", sb["game"]["board"])

    a.take("state")
    await b.send({"t": "move", "move": {"type": "place", "node": "0,-1"}})
    sa2 = await a.wait("state")
    print("A sees current:", sa2["game"]["current"])

    await b.send({"t": "move", "move": {"type": "place", "node": "1,1"}})
    rj = await b.wait("reject")
    print("B illegal ->", rj.get("message") if rj else None)

    await a.send({"t": "chat", "text": "你好，棋逢对手"})
    cm = await b.wait("chat")
    print("B chat ->", cm["msg"]["text"] if cm else None)

    a.take("state")
    await b.send({"t": "resign"})
    ov = await a.wait("state")
    print("A over ->", ov["room"]["overInfo"] if ov else None)

    print("--- 重连 ---")
    await b.ws.close()
    await asyncio.sleep(0.8)
    b2 = await Client("乙", "pb").connect()
    init = b2.last("init")
    print("reconnect you:", init.get("you") if init else None, "phase:", init["game"]["phase"] if init else None)
    print("A sees presence:", [(m["room"]["players"]["blue"] or {}).get("online") for m in a.take("presence")])

    await a.ws.close(); await b2.ws.close()
    print("done")


asyncio.run(main())
