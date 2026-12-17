// 3. adim: Kaniti kontrata gonderir, kontrat dogrular ve odemeyi creator'a aktarir.
const { ethers, EXPLORER, setup, readJson, toStruct, explain, fees } = require("./ortak");

async function main() {
  const { escrow, provider } = setup();
  const deal = readJson("demo-deal.json");
  if (!deal) throw new Error("Once: node 1-anlasma-olustur.js");
  const att = readJson(`proof-deal-${deal.dealId}.json`);
  if (!att) throw new Error("Once: node 2-kanit-uret.js");

  const d = await escrow.deals(deal.dealId);
  let rc;
  try {
    const tx = await escrow.claim(deal.dealId, toStruct(att), { gasLimit: 1_500_000, ...(await fees(provider)) });
    console.log("Islem:", `${EXPLORER}/tx/${tx.hash}`);
    rc = await tx.wait();
  } catch (e) {
    throw new Error(explain(escrow, e));
  }
  // Bakiyeleri islemin kendi blogundan oku (herkese acik RPC'ler bazen bir blok geriden gelir)
  const before = await provider.getBalance(d.creator, rc.blockNumber - 1);
  const after = await provider.getBalance(d.creator, rc.blockNumber);
  console.log("\n===== ODEME YAPILDI =====");
  console.log("Creator:", d.creator);
  console.log("Creator'a gecen:", ethers.utils.formatEther(after.sub(before)), "Sepolia ETH");
  console.log("Kontrat:", `${EXPLORER}/address/${escrow.address}`);
}

main().catch((e) => {
  console.error("\n===== HATA =====\n" + (e.message || e));
  process.exit(1);
});
