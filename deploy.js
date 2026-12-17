// PromoEscrow kontratini Ethereum Sepolia test agina kurar.
// Kullanim: node deploy.js
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC = process.env.RPC || "https://ethereum-sepolia-rpc.publicnode.com";
const CHAIN_ID = Number(process.env.CHAIN_ID || 11155111);
const PRIMUS_ATTESTOR = "0x5ed3176045f68617b0958a61ac1868875c98c14d"; // zktls-core-sdk kanitlarini imzalayan Primus adresi

async function main() {
  const keyFile = path.join(__dirname, "test-cuzdan.txt");
  if (!fs.existsSync(keyFile)) throw new Error("Once: node test-cuzdan-olustur.js");
  const key = fs.readFileSync(keyFile, "utf8").match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/)[1];

  const provider = new ethers.providers.JsonRpcProvider(RPC, CHAIN_ID);
  const wallet = new ethers.Wallet(key, provider);
  const bal = await wallet.getBalance();
  console.log("Test cuzdani:", wallet.address);
  console.log("Bakiye:", ethers.utils.formatEther(bal), "Sepolia ETH");
  if (bal.lt(ethers.utils.parseEther("0.005"))) throw new Error("Bakiye yetersiz, once test cuzdanina Sepolia ETH gonder");

  const outFile = path.join(__dirname, "deployed-sepolia.json");
  if (fs.existsSync(outFile)) {
    console.log("Kontrat zaten kurulmus:", JSON.parse(fs.readFileSync(outFile, "utf8")).address);
    return;
  }

  const art = JSON.parse(fs.readFileSync(path.join(__dirname, "contracts", "PromoEscrow.json"), "utf8"));
  const factory = new ethers.ContractFactory(art.abi, art.bytecode, wallet);
  console.log("Kontrat kuruluyor...");
  const block = await provider.getBlock("latest");
  const tip = ethers.utils.parseUnits("0.01", "gwei");
  const c = await factory.deploy(PRIMUS_ATTESTOR, { maxPriorityFeePerGas: tip, maxFeePerGas: block.baseFeePerGas.mul(2).add(tip) });
  console.log("Islem:", "https://sepolia.etherscan.io/tx/" + c.deployTransaction.hash);
  await c.deployed();

  fs.writeFileSync(outFile, JSON.stringify({ network: "sepolia", chainId: CHAIN_ID, address: c.address, deployBlock: (await c.deployTransaction.wait()).blockNumber, attestor: PRIMUS_ATTESTOR, deployTx: c.deployTransaction.hash }, null, 2));
  console.log("\n===== KURULDU =====");
  console.log("Kontrat adresi:", c.address);
  console.log("Etherscan:", "https://sepolia.etherscan.io/address/" + c.address);
}

main().catch((e) => {
  console.error("\n===== HATA =====");
  console.error(e.reason || e.message || e);
  process.exit(1);
});
