const hre = require("hardhat");

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function main() {
  const txHash = mustEnv("TX_HASH");
  const tokenAddress = mustEnv("TOKEN_ADDRESS");

  console.log("TX_HASH:", txHash);
  console.log("TOKEN_ADDRESS:", tokenAddress);

  const provider = hre.ethers.provider;
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt) throw new Error("Receipt not found yet. Wait for confirmations.");

  console.log("status:", receipt.status, "blockNumber:", receipt.blockNumber, "gasUsed:", receipt.gasUsed.toString());

  const token = await hre.ethers.getContractAt("Token98k", tokenAddress);
  const iface = token.interface;

  const parsed = [];
  for (const log of receipt.logs) {
    // only try parsing logs from Token98k contract
    if (log.address.toLowerCase() !== tokenAddress.toLowerCase()) continue;
    try {
      const ev = iface.parseLog(log);
      parsed.push(ev);
    } catch (_) {}
  }

  if (parsed.length === 0) {
    console.log("No Token98k logs parsed in this tx.");
  } else {
    for (const ev of parsed) {
      console.log(`Event ${ev.name}:`);
      for (const [k, v] of Object.entries(ev.args)) {
        if (!Number.isNaN(Number(k))) continue; // skip numeric indices
        if (hre.ethers.BigNumber.isBigNumber(v)) {
          console.log(`  ${k}: ${v.toString()}`);
        } else {
          console.log(`  ${k}: ${v}`);
        }
      }
    }
  }

  // Also show native value movement hint: from/to/value
  const tx = await provider.getTransaction(txHash);
  if (tx) {
    console.log("tx.from:", tx.from);
    console.log("tx.to:", tx.to);
    console.log("tx.value(wei):", tx.value.toString());
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});


