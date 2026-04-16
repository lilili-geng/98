const hre = require("hardhat");
const { ethers } = require("ethers");
const axios = require("axios");

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function waitTx(tx, label) {
  process.stdout.write(`${label}... `);
  const receipt = await tx.wait();
  console.log(`✅ ok (tx=${receipt.transactionHash})`);
  return receipt;
}

async function main() {
  const { PRIVATE_KEY, BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

  if (!PRIVATE_KEY) {
    throw new Error("Missing PRIVATE_KEY in .env");
  }
  if (!BSC_MAINNET_RPC) {
    throw new Error("Missing BSC_MAINNET_RPC in .env");
  }

  // 自定义 fetchJson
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

  provider.resolveName = async (name) => {
    if (ethers.utils.isAddress(name)) return name;
    throw new Error(`ENS resolution not supported on BSC network. Use address instead of: ${name}`);
  };

  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  const signerAddr = await signer.getAddress();
  console.log("Signer:", signerAddr);

  // 从部署信息读取合约地址
  const deploymentInfo = require("../deployments/bsc-56-latest.json");
  const token98kAddress = deploymentInfo.contracts.Token98k.address;
  const userAddress = process.env.USER_ADDRESS || process.argv[2];

  if (!userAddress) {
    throw new Error("请提供用户地址: USER_ADDRESS=0x... 或作为命令行参数");
  }

  const userAddr = ethers.utils.getAddress(userAddress);
  console.log("目标用户地址:", userAddr);
  console.log("Token98k:", token98kAddress);
  console.log("");

  const token98k = await hre.ethers.getContractAt("Token98k", token98kAddress, signer);

  // 检查当前白名单状态
  console.log("🔍 检查当前白名单状态...");
  const isWhitelisted = await token98k._feeWhiteList(userAddr);
  console.log(`   是否在白名单: ${isWhitelisted ? "✅ 是" : "❌ 否"}`);
  console.log("");

  if (!isWhitelisted) {
    console.log("⚠️  用户不在白名单，无需移除");
    return;
  }

  // 移除白名单
  console.log("🚀 移除用户白名单...");
  try {
    const tx = await token98k.setFeeWhiteList(userAddr, false);
    await waitTx(tx, "Token98k.setFeeWhiteList");
    
    console.log("");
    console.log("✅ 白名单移除成功！");
    console.log("   用户地址:", userAddr);
    console.log("   交易哈希:", tx.hash);
    console.log("");
    console.log("📝 接下来：");
    console.log("   1. 用户再次买入时会扣6%税（5% NFT分红 + 1% 推荐）");
    console.log("   2. 会产生 NftDividendBuyFunded 事件");
    console.log("   3. 分红池会收到BNB");
  } catch (e) {
    console.error("❌ 移除失败:", e?.message || e);
    if (e.reason) {
      console.error("   失败原因:", e.reason);
    }
    throw e;
  }
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

