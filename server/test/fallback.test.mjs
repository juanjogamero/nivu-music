import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fetchAudio, fallbackStats, instances } from "../fallback.mjs";

test("alternativa gratuita: prueba instancias, descarta las rotas y baja el audio", async () => {
  const audio = Buffer.alloc(50_000, 7);
  const srv = http.createServer((req, res) => {
    if (req.url === "/streams/jNQXAC9IVRw") {
      const base = `http://127.0.0.1:${srv.address().port}`;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          audioStreams: [
            { url: `${base}/a`, mimeType: "audio/webm", bitrate: 160000 },
            { url: `${base}/b`, mimeType: "audio/webm", bitrate: 50000 },
            { url: `${base}/v`, mimeType: "video/mp4", bitrate: 999999 },
          ],
        }),
      );
    } else if (req.url === "/a" || req.url === "/b") {
      res.setHeader("x-which", req.url);
      res.end(audio);
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "fb-"));
  const env = {
    PIPED_INSTANCES: `http://127.0.0.1:1, http://127.0.0.1:${port}, http://evil.example`,
  };
  assert.equal(instances(env).length, 2); // la no-https externa se ignora
  assert.equal(
    await fetchAudio({ videoId: "jNQXAC9IVRw", quality: "high", dir, env }),
    true,
  );
  assert.equal((await fsp.stat(path.join(dir, "audio.webm"))).size, 50_000);
  assert.equal(fallbackStats.ok, 1);
  assert.equal(
    await fetchAudio({ videoId: "aaaaaaaaaaa", quality: "high", dir, env }),
    false,
  );
  assert.equal(fallbackStats.fail, 1);
  assert.equal(
    await fetchAudio({ videoId: "../etc/passwd", quality: "high", dir, env }),
    false,
  );
  srv.close();
});
