// Bu proje icin yeni ve bos bir TEST cuzdani olusturur.
// Anahtar "test-cuzdan.txt" dosyasina yazilir. Bu dosyayi kimseyle paylasma.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const file = path.join(__dirname, "test-cuzdan.txt");
if (fs.existsSync(file)) {
  const key = fs.readFileSync(file, "utf8").match(/PRIVATE_KEY=(0x[0-9a-fA-F]{64})/);
  if (!key) throw new Error("test-cuzdan.txt bozuk gorunuyor");
  console.log("Test cuzdani zaten var.");
  console.log("Adres:", new ethers.Wallet(key[1]).address);
  process.exit(0);
}
const w = ethers.Wallet.createRandom();
fs.writeFileSync(file, `# SADECE TEST AGI ICIN. KIMSEYLE PAYLASMA.\nADDRESS=${w.address}\nPRIVATE_KEY=${w.privateKey}\n`);
console.log("Yeni test cuzdani olusturuldu.");
console.log("Adres:", w.address);
console.log("Bu adrese Ethereum Sepolia agindan 0.05 ETH gonder.");
