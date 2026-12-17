// 2. adim: Postun hala yayinda oldugunu Primus zkTLS ile kanitlar.
// Kanit creator adresine baglanir. Sonra kontrata gondermeden once kontrolden gecirilir.
const fs = require("fs");
const path = require("path");
const { PrimusCoreTLS } = require("@primuslabs/zktls-core-sdk");
const { setup, readJson, writeJson, toStruct, explain } = require("./ortak");

function loadPrimusKeys() {
  const txt = fs.readFileSync(path.join(__dirname, "anahtarlar.txt"), "utf8");
  const get = (k) => (txt.match(new RegExp("^\\s*" + k + "\\s*=\\s*(.+?)\\s*$", "m")) || [])[1];
  const appId = get("PRIMUS_APP_ID"), appSecret = get("PRIMUS_APP_SECRET");
  if (!appId || !appSecret) throw new Error("anahtarlar.txt icinde PRIMUS_APP_ID veya PRIMUS_APP_SECRET bos");
  return { appId, appSecret };
}

async function main() {
  const { escrow, provider } = setup();
  const deal = readJson("demo-deal.json");
  if (!deal) throw new Error("Once: node 1-anlasma-olustur.js");
  const d = await escrow.deals(deal.dealId);

  const readyAt = Number(d.createdAt) + Number(d.minLiveSeconds) + 5;
  let now = (await provider.getBlock("latest")).timestamp;
  while (now < readyAt) {
    console.log(`Bekleme suresi doluyor, ${readyAt - now} sn kaldi...`);
    await new Promise((r) => setTimeout(r, Math.min(15, readyAt - now) * 1000));
    now = (await provider.getBlock("latest")).timestamp;
  }

  const { appId, appSecret } = loadPrimusKeys();
  const zk = new PrimusCoreTLS();
  await zk.init(appId, appSecret, "wasm");

  const request = {
    url: `https://cdn.syndication.twimg.com/tweet-result?id=${d.tweetId}&token=a`,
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

  console.log("Kanit uretiliyor, creator adresine baglaniyor:", d.creator);
  const req = zk.generateRequestParams(request, responseResolves, d.creator);
  req.setAttMode({ algorithmType: "proxytls" });
  const att = await zk.startAttestation(req, 3 * 60 * 1000);
  const sdkOk = zk.verifyAttestation(att);
  const file = `proof-deal-${deal.dealId}.json`;
  writeJson(file, att);
  console.log("SDK dogrulamasi:", sdkOk ? "BASARILI" : "BASARISIZ");
  console.log("Veri:", att.data);
  try { await zk.close(); } catch (_) {}

  // Kontrat bu kaniti kabul eder mi? (islem gondermeden kontrol)
  try {
    await escrow.checkProof(toStruct(att), d.creator, d.tweetId, d.handle, d.tag);
    console.log("\n===== KANIT HAZIR =====");
    console.log("Kontrat kontrolu: GECTI");
    console.log("Kaydedildi:", file);
    console.log("Sonra: node 3-odeme-al.js");
  } catch (e) {
    throw new Error("Kontrat kaniti kabul etmedi: " + explain(escrow, e));
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("\n===== HATA =====\n" + (e.message || e));
  process.exit(1);
});
