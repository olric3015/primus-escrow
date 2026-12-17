const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const realAtt = require("./att-jack.json");

const PRIMUS_ATTESTOR = "0x5ed3176045f68617b0958a61ac1868875c98c14d";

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

// Same digest as PrimusZKTLS.encodeAttestation
function digestOf(a) {
  const req = ethers.keccak256(
    ethers.solidityPacked(["string", "string", "string", "string"], [a.request.url, a.request.header, a.request.method, a.request.body])
  );
  let packed = "0x";
  for (const r of a.reponseResolve) {
    packed = ethers.solidityPacked(["bytes", "string", "string", "string"], [packed, r.keyName, r.parseType, r.parsePath]);
  }
  const res = ethers.keccak256(packed);
  return ethers.keccak256(
    ethers.solidityPacked(
      ["address", "bytes32", "bytes32", "string", "string", "uint64", "string"],
      [a.recipient, req, res, a.data, a.attConditions, a.timestamp, a.additionParams]
    )
  );
}

function makeAtt({ recipient, tweetId, author, text, timestampMs }) {
  return {
    recipient,
    request: {
      url: `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=a`,
      header: '{"User-Agent":"Mozilla/5.0"}',
      method: "GET",
      body: "",
    },
    reponseResolve: [
      { keyName: "id", parseType: "", parsePath: "$.id_str" },
      { keyName: "author", parseType: "", parsePath: "$.user.screen_name" },
      { keyName: "text", parseType: "", parsePath: "$.text" },
      { keyName: "created_at", parseType: "", parsePath: "$.created_at" },
    ],
    data: JSON.stringify({ author, created_at: "2026-12-17T10:00:00.000Z", id: tweetId, text }),
    attConditions: "[]",
    timestamp: timestampMs,
    additionParams: '{"algorithmType":"proxytls"}',
    attestors: [{ attestorAddr: "0x0000000000000000000000000000000000000000", url: "test" }],
    signatures: [],
  };
}

function sign(att, wallet) {
  const sig = wallet.signingKey.sign(digestOf(att));
  att.signatures = [ethers.Signature.from(sig).serialized];
  return att;
}

describe("PromoEscrow — real Primus attestation", function () {
  let escrow;
  before(async () => {
    escrow = await ethers.deployContract("PromoEscrow", [PRIMUS_ATTESTOR]);
  });

  it("accepts the real Primus attestation (jack's first tweet)", async () => {
    expect(await escrow.checkProof(toStruct(realAtt), ethers.ZeroAddress, "20", "jack", "twttr")).to.equal(true);
  });

  it("rejects when the tag is not in the text", async () => {
    await expect(escrow.checkProof(toStruct(realAtt), ethers.ZeroAddress, "20", "jack", "@primus_labs")).to.be.revertedWithCustomError(escrow, "TagMissing");
  });

  it("rejects a different author", async () => {
    await expect(escrow.checkProof(toStruct(realAtt), ethers.ZeroAddress, "20", "olric", "twttr")).to.be.revertedWithCustomError(escrow, "WrongAuthor");
  });

  it("rejects a proof for a different tweet", async () => {
    await expect(escrow.checkProof(toStruct(realAtt), ethers.ZeroAddress, "21", "jack", "twttr")).to.be.revertedWithCustomError(escrow, "WrongUrl");
  });

  it("rejects tampered data", async () => {
    const t = JSON.parse(JSON.stringify(realAtt));
    t.data = t.data.replace("just setting up my twttr", "just setting up my twttx");
    await expect(escrow.checkProof(toStruct(t), ethers.ZeroAddress, "20", "jack", "twttx")).to.be.revertedWithCustomError(escrow, "BadSignature");
  });

  it("rejects a proof bound to someone else", async () => {
    const [a] = await ethers.getSigners();
    await expect(escrow.checkProof(toStruct(realAtt), a.address, "20", "jack", "twttr")).to.be.revertedWithCustomError(escrow, "WrongRecipient");
  });
});

describe("PromoEscrow — full flow (test attestor key)", function () {
  const DAY = 24 * 60 * 60;
  let escrow, brand, creator, other, attestorWallet;
  const tweetId = "2133510970807112025";
  const text = "Primus Community XP closes on Dec 31 @primus_labs";

  beforeEach(async () => {
    [brand, creator, other] = await ethers.getSigners();
    attestorWallet = ethers.Wallet.createRandom();
    escrow = await ethers.deployContract("PromoEscrow", [attestorWallet.address]);
  });

  async function openDeal() {
    const now = await time.latest();
    await escrow.connect(brand).createDeal(creator.address, tweetId, "OlricOnlyfornft", "@primus_labs", 7 * DAY, now + 10 * DAY, {
      value: ethers.parseEther("0.01"),
    });
    return now;
  }

  it("pays the creator after 7 days with a valid proof", async () => {
    const start = await openDeal();
    await time.increase(7 * DAY + 60);
    const att = sign(makeAtt({ recipient: creator.address, tweetId, author: "OlricOnlyfornft", text, timestampMs: (start + 7 * DAY + 30) * 1000 }), attestorWallet);
    await expect(escrow.connect(other).claim(1, toStruct(att))).to.changeEtherBalances([creator, escrow], [ethers.parseEther("0.01"), -ethers.parseEther("0.01")]);
    expect((await escrow.deals(1)).status).to.equal(2n);
  });

  it("rejects a proof taken before 7 days", async () => {
    const start = await openDeal();
    await time.increase(7 * DAY + 60);
    const att = sign(makeAtt({ recipient: creator.address, tweetId, author: "OlricOnlyfornft", text, timestampMs: (start + 3 * DAY) * 1000 }), attestorWallet);
    await expect(escrow.claim(1, toStruct(att))).to.be.revertedWithCustomError(escrow, "TooEarly");
  });

  it("cannot be paid twice", async () => {
    const start = await openDeal();
    await time.increase(7 * DAY + 60);
    const att = sign(makeAtt({ recipient: creator.address, tweetId, author: "OlricOnlyfornft", text, timestampMs: (start + 7 * DAY + 30) * 1000 }), attestorWallet);
    await escrow.claim(1, toStruct(att));
    await expect(escrow.claim(1, toStruct(att))).to.be.revertedWithCustomError(escrow, "NotOpen");
  });

  it("rejects a proof signed by a non-Primus key", async () => {
    const start = await openDeal();
    await time.increase(7 * DAY + 60);
    const fake = ethers.Wallet.createRandom();
    const att = sign(makeAtt({ recipient: creator.address, tweetId, author: "OlricOnlyfornft", text, timestampMs: (start + 7 * DAY + 30) * 1000 }), fake);
    await expect(escrow.claim(1, toStruct(att))).to.be.revertedWithCustomError(escrow, "BadSignature");
  });

  it("lets the brand refund only after the deadline", async () => {
    await openDeal();
    await expect(escrow.connect(brand).refund(1)).to.be.revertedWithCustomError(escrow, "DeadlineNotReached");
    await time.increase(10 * DAY + 60);
    await expect(escrow.connect(other).refund(1)).to.be.revertedWithCustomError(escrow, "NotBrand");
    await expect(escrow.connect(brand).refund(1)).to.changeEtherBalance(brand, ethers.parseEther("0.01"));
  });

  it("blocks claims after the deadline", async () => {
    const start = await openDeal();
    await time.increase(10 * DAY + 60);
    const att = sign(makeAtt({ recipient: creator.address, tweetId, author: "OlricOnlyfornft", text, timestampMs: (start + 8 * DAY) * 1000 }), attestorWallet);
    await expect(escrow.claim(1, toStruct(att))).to.be.revertedWithCustomError(escrow, "DeadlinePassed");
  });

  it("rejects bad deal params", async () => {
    const now = await time.latest();
    await expect(escrow.createDeal(creator.address, "12ab", "x", "@p", DAY, now + 2 * DAY, { value: 1 })).to.be.revertedWithCustomError(escrow, "InvalidParams");
    await expect(escrow.createDeal(creator.address, "123", "x", "@p", DAY, now + DAY, { value: 1 })).to.be.revertedWithCustomError(escrow, "InvalidParams");
    await expect(escrow.createDeal(creator.address, "123", "x", "@p", DAY, now + 2 * DAY)).to.be.revertedWithCustomError(escrow, "InvalidParams");
  });
});
