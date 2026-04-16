const hre = require("hardhat");

async function waitTx(tx, label) {
  process.stdout.write(`${label}... `);
  const receipt = await tx.wait();
  console.log(`ok (tx=${receipt.transactionHash})`);
  return receipt;
}

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function getAddress(signer) {
  if (typeof signer.getAddress === "function") return await signer.getAddress();
  return signer.address;
}

async function main() {
  const [signer] = await hre.ethers.getSigners();
  const signerAddr = await getAddress(signer);
  console.log("Signer:", signerAddr);

  const tokenAddress = mustEnv("TOKEN_ADDRESS");
  const sellAmount = mustEnv("SELL_AMOUNT_TOKEN"); // e.g. "10.5"
  const decimals = parseInt(process.env.TOKEN_DECIMALS || "18", 10);

  if (Number.isNaN(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid TOKEN_DECIMALS=${process.env.TOKEN_DECIMALS}`);
  }

  console.log("Token:", tokenAddress);
  console.log("SELL_AMOUNT_TOKEN:", sellAmount);
  console.log("TOKEN_DECIMALS:", decimals);

  const token = await hre.ethers.getContractAt("Token98k", tokenAddress, signer);

  // “转入合约地址即卖出”：transfer(to=tokenAddress, amount) => Token98k.transfer() 内部触发 sell()
  const amountWei = hre.ethers.utils.parseUnits(sellAmount, decimals);
  await waitTx(await token.transfer(tokenAddress, amountWei), "Token98k.transfer (sell)");

  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});


