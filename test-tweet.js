// Fizibilite testi: herkese acik bir X postu icin Primus zkTLS kaniti uret.
// Kullanim: node test-tweet.js [TWEET_ID]
const fs = require("fs");
const path = require("path");
const { PrimusCoreTLS } = require("@primuslabs/zktls-core-sdk");

function loadEnv() {
  const p = path.join(__dirname, "anahtarlar.txt");
  if (!fs.existsSync(p)) throw new Error("anahtarlar.txt dosyasi bulunamadi");
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

async function main() {
  loadEnv();
  const appId = process.env.PRIMUS_APP_ID;
  const appSecret = process.env.PRIMUS_APP_SECRET;
  if (!appId || !appSecret) throw new Error("anahtarlar.txt icinde PRIMUS_APP_ID veya PRIMUS_APP_SECRET bos");

  const tweetId = (process.argv[2] || "20").trim();
  if (!/^\d+$/.test(tweetId)) throw new Error("Tweet ID sadece rakam olmali");
  const url = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=a`;

  console.log("1/4 Baslatiliyor (wasm modu)...");
  const zk = new PrimusCoreTLS();
  const init = await zk.init(appId, appSecret, "wasm");
  console.log("    init:", init);

  const request = {
    url,
    method: "GET",
    header: { "User-Agent": "Mozilla/5.0" },
    body: "",
  };
  const responseResolves = [
    { keyName: "id", parsePath: "$.id_str" },
    { keyName: "author", parsePath: "$.user.screen_name" },
    { keyName: "text", parsePath: "$.text" },
    { keyName: "created_at", parsePath: "$.created_at" },
  ];

  console.log("2/4 Istek hazirlaniyor:", url);
  const req = zk.generateRequestParams(request, responseResolves);
  req.setAttMode({ algorithmType: "proxytls" });

  console.log("3/4 Kanit uretiliyor (1-2 dk surebilir)...");
  const t0 = Date.now();
  const attestation = await zk.startAttestation(req, 3 * 60 * 1000);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);

  console.log("4/4 Dogrulaniyor...");
  const ok = zk.verifyAttestation(attestation);

  fs.writeFileSync(path.join(__dirname, "attestation.json"), JSON.stringify(attestation, null, 2));
  console.log("\n===== SONUC =====");
  console.log("Dogrulama:", ok ? "BASARILI" : "BASARISIZ");
  console.log("Sure:", secs, "sn");
  console.log("Veri:", attestation && attestation.data);
  console.log("Zaman damgasi:", attestation && attestation.timestamp);
  console.log("Kanit attestation.json dosyasina kaydedildi.");
  try { await zk.close(); } catch (_) {}
  process.exit(0);
}

main().catch((e) => {
  console.error("\n===== HATA =====");
  console.error(e && (e.code ? `kod ${e.code}: ` : "") + (e && (e.message || JSON.stringify(e))));
  process.exit(1);
});
