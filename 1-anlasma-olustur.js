// 1. adim: Marka (test cuzdani) odemeyi kontrata kilitler.
const { ethers, DEMO, EXPLORER, setup, readJson, writeJson, explain, readCreator, fees } = require("./ortak");

async function main() {
  const { wallet, escrow, provider } = setup();
  const existing = readJson("demo-deal.json");
  if (existing) {
    console.log("Demo anlasmasi zaten var. Anlasma no:", existing.dealId);
    return;
  }
  const creator = readCreator();
  const block = await provider.getBlock("latest");
  const deadline = block.timestamp + DEMO.deadlineSeconds;

  console.log("Marka (test cuzdani):", wallet.address);
  console.log("Creator:", creator);
  console.log("Post:", `https://x.com/${DEMO.handle}/status/${DEMO.tweetId}`);
  console.log("Etiket:", DEMO.tag, "| Kilitlenen:", DEMO.amountEth, "Sepolia ETH | Bekleme:", DEMO.minLiveSeconds, "sn");

  try {
    const tx = await escrow.createDeal(creator, DEMO.tweetId, DEMO.handle, DEMO.tag, DEMO.minLiveSeconds, deadline, {
      value: ethers.utils.parseEther(DEMO.amountEth),
      ...(await fees(provider)),
    });
    console.log("Islem:", `${EXPLORER}/tx/${tx.hash}`);
    const rc = await tx.wait();
    const ev = rc.events.find((x) => x.event === "DealCreated");
    const dealId = ev.args.id.toString();
    const d = await escrow.deals(dealId);
    writeJson("demo-deal.json", { dealId, createdAt: Number(d.createdAt), minLiveSeconds: DEMO.minLiveSeconds, deadline, tx: tx.hash });
    console.log("\n===== ANLASMA OLUSTU =====");
    console.log("Anlasma no:", dealId);
    console.log(`Kanit en erken ${DEMO.minLiveSeconds} saniye sonra alinabilir. Sonra: node 2-kanit-uret.js`);
  } catch (e) {
    throw new Error(explain(escrow, e));
  }
}

main().catch((e) => {
  console.error("\n===== HATA =====\n" + (e.message || e));
  process.exit(1);
});
