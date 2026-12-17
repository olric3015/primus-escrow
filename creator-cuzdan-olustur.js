// Demo icin odemeyi alacak "creator" test cuzdanini olusturur.
// Anahtar "creator-cuzdan.txt" dosyasina yazilir. Bu dosyayi kimseyle paylasma.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const file = path.join(__dirname, "creator-cuzdan.txt");
if (fs.existsSync(file)) {
  const m = fs.readFileSync(file, "utf8").match(/ADDRESS=(0x[0-9a-fA-F]{40})/);
  console.log("Creator cuzdani zaten var:", m[1]);
  process.exit(0);
}
const w = ethers.Wallet.createRandom();
fs.writeFileSync(file, `# SADECE TEST AGI ICIN. KIMSEYLE PAYLASMA.\nADDRESS=${w.address}\nPRIVATE_KEY=${w.privateKey}\n`);
console.log("Creator test cuzdani olusturuldu:", w.address);
