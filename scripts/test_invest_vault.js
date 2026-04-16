const hre = require("hardhat");
const { ethers } = require("hardhat");
const axios = require("axios");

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

async function main() {
  const { PRIVATE_KEY, BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

  if (!PRIVATE_KEY) {
    throw new Error("Missing PRIVATE_KEY in .env");
  }
  if (!BSC_MAINNET_RPC) {
    throw new Error("Missing BSC_MAINNET_RPC in .env");
  }

  // 自定义 fetchJson，支持 Tatum 的 x-api-key Header，并避免 ENS 解析
  const customFetchJson = async (url, json) => {
    const headers = {
      accept: "application/json",
      "content-type": "application/json",
      ...(BSC_RPC_API_KEY ? { "x-api-key": BSC_RPC_API_KEY } : {})
    };

    const resp = await axios.post(url, json, {
      headers,
      timeout: 30000
    });
    return resp.data;
  };

  const connection = {
    url: BSC_MAINNET_RPC,
    fetchJson: customFetchJson
  };

  const network = {
    chainId: 56,
    name: "bsc",
    ensAddress: null
  };

  const provider = new ethers.providers.JsonRpcProvider(connection, network);
  provider.pollingInterval = 3000;

  // 禁用 ENS 解析，防止 network does not support ENS 报错
  provider.resolveName = async (name) => {
    if (ethers.utils.isAddress(name)) return name;
    throw new Error(`ENS resolution not supported on BSC network. Use address instead of: ${name}`);
  };

  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  const signerAddr = await signer.getAddress();
  console.log("Signer:", signerAddr);

  const vaultAddress = mustEnv("VAULT_ADDRESS");
  const amountBnb = mustEnv("AMOUNT_BNB"); // e.g. "0.001"

  // orderIndex 用于链上事件/补仓追踪：不给就用当前时间戳
  const orderIndex =
    process.env.ORDER_INDEX && process.env.ORDER_INDEX.trim() !== ""
      ? process.env.ORDER_INDEX.trim()
      : `${Math.floor(Date.now() / 1000)}`;

  console.log("Vault:", vaultAddress);
  console.log("AMOUNT_BNB:", amountBnb);
  console.log("ORDER_INDEX:", orderIndex);

  const vault = await hre.ethers.getContractAt("DailyVault", vaultAddress, signer);

  // Print vault config for debugging
  try {
    const [owner, operator, token98k, usdtToken, routerAddress] = await Promise.all([
      vault.owner(),
      vault.operator(),
      vault.token98k(),
      vault.usdtToken(),
      vault.routerAddress(),
    ]);
    console.log("Vault.owner:", owner);
    console.log("Vault.operator:", operator);
    console.log("Vault.token98k:", token98k);
    console.log("Vault.usdtToken:", usdtToken);
    console.log("Vault.routerAddress:", routerAddress);
  } catch (e) {
    console.log("Warn: failed to read vault config:", e?.message || e);
  }

  const valueWei = hre.ethers.utils.parseEther(amountBnb);

  // Preflight: callStatic to surface revert reason (no state change)
  try {
    await vault.callStatic.invest(orderIndex, { value: valueWei });
    console.log("Preflight callStatic.invest: ok");
  } catch (e) {
    console.error("Preflight callStatic.invest failed:");
    console.error(e?.error?.message || e?.reason || e?.message || e);
    // still attempt sending if you want, but default is to stop to avoid burning gas
    throw e;
  }

  await waitTx(
    await vault.invest(orderIndex, { value: valueWei }),
    "DailyVault.invest"
  );

  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});


