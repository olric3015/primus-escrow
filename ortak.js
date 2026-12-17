// Demo script'lerinin ortak ayarlari ve yardimcilari.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const DIR = __dirname;
const RPC = process.env.RPC || "https://ethereum-sepolia-rpc.publicnode.com";
const CHAIN_ID = Number(process.env.CHAIN_ID || 11155111);
const EXPLORER = "https://sepolia.etherscan.io";

// ---- Demo anlasmasi ----
const DEMO = {
  // creator (odemeyi alan) adresi creator-cuzdan.txt dosyasindan okunur
  tweetId: "2125942324018520183", // @OlricOnlyfornft, 26 Kasim, Primus zkTLS postu
  handle: "OlricOnlyfornft",
  tag: "@primus_labs",
  minLiveSeconds: 120, // demo icin 2 dakika (gercekte ornegin 7 gun)
  deadlineSeconds: 24 * 60 * 60, // 1 gun icinde kanit gelmezse marka parasini geri alabilir
  amountEth: "0.001",
};

function readCreator() {
  const f = path.join(DIR, "creator-cuzdan.txt");
  if (!fs.existsSync(f)) throw new Error("creator-cuzdan.txt yok. Once: node creator-cuzdan-olustur.js");
  return fs.readFileSync(f, "utf8").match(/ADDRESS=(0x[0-9a-fA-F]{40})/)[1];
}

// Dusuk ama yeterli islem ucreti (ethers v5 varsayilan 1.5 gwei bahsisi test agi icin gereksiz yuksek)
async function fees(provider) {
  const block = await provider.getBlock("latest");
  const base = block.baseFeePerGas || ethers.utils.parseUnits("1", "gwei");
  const tip = ethers.utils.parseUnits("0.01", "gwei");
  return { maxPriorityFeePerGas: tip, maxFeePerGas: base.mul(2).add(tip) };
}

function readKey() {
  const f = path.join(DIR, "test-cuzdan.txt");
  if (!fs.existsSync(f)) throw new Error("test-cuzdan.txt yok. Once: node test-cuzdan-olustur.js");
  return fs.readFileSync(f, "utf8").match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)[1];
}

function setup() {
  const provider = new ethers.providers.JsonRpcProvider(RPC, CHAIN_ID);
  const wallet = new ethers.Wallet(readKey(), provider);
  const dep = JSON.parse(fs.readFileSync(path.join(DIR, "deployed-sepolia.json"), "utf8"));
  const art = JSON.parse(fs.readFileSync(path.join(DIR, "contracts", "PromoEscrow.json"), "utf8"));
  const escrow = new ethers.Contract(dep.address, art.abi, wallet);
  return { provider, wallet, escrow, dep };
}

function readJson(name) {
  const f = path.join(DIR, name);
  if (!fs.existsSync(f)) return null;
  return JSON.parse(fs.readFileSync(f, "utf8"));
}

function writeJson(name, obj) {
  fs.writeFileSync(path.join(DIR, name), JSON.stringify(obj, null, 2));
}

// Primus kanit dosyasini kontratin bekledigi yapiya cevirir
function toStruct(a) {
  return {
    recipient: a.recipient,
    request: { url: a.request.url, header: a.request.header, method: a.request.method, body: a.request.body },
    reponseResolve: a.reponseResolve.map((r) => ({ keyName: r.keyName, parseType: r.parseType, parsePath: r.parsePath })),
    data: a.data,
    attConditions: a.attConditions,
    timestamp: a.timestamp,
    additionParams: a.additionParams,
    attestors: a.attestors.map((s) => ({ attestorAddr: s.attestorAddr, url: s.url })),
    signatures: a.signatures,
  };
}

const REASONS = {
  WrongRecipient: "kanit baska bir adrese bagli",
  WrongUrl: "kanit baska bir posta ait",
  WrongResolves: "kanittaki alanlar beklenen alanlar degil",
  BadSignature: "Primus imzasi gecersiz",
  WrongAuthor: "postu yazan hesap farkli",
  WrongTweet: "post ID uyusmuyor",
  TagMissing: "postta etiket yok",
  TooEarly: "kanit, bekleme suresi dolmadan alinmis",
  DeadlinePassed: "son tarih gecmis",
  NotOpen: "anlasma acik degil (odenmis ya da iade edilmis)",
  InvalidParams: "anlasma bilgileri gecersiz",
};

function explain(escrow, e) {
  const data = e?.error?.data?.data || e?.error?.data || e?.data || e?.error?.error?.data;
  if (typeof data === "string" && data.startsWith("0x") && data.length >= 10) {
    try {
      const p = escrow.interface.parseError(data);
      return `${p.name}${REASONS[p.name] ? " (" + REASONS[p.name] + ")" : ""}`;
    } catch (_) {}
  }
  return e?.reason || e?.message || String(e);
}

module.exports = { ethers, DEMO, EXPLORER, setup, readJson, writeJson, toStruct, explain, readCreator, fees };
