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

  // 自定义 fetchJson，支持 Tatum 的 x-api-key Header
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

  // 禁用 ENS 解析
  provider.resolveName = async (name) => {
    if (ethers.utils.isAddress(name)) return name;
    throw new Error(`ENS resolution not supported on BSC network. Use address instead of: ${name}`);
  };

  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  const signerAddr = await signer.getAddress();
  console.log("Signer:", signerAddr);

  // 从部署信息读取合约地址
  const deploymentInfo = require("../deployments/bsc-56-latest.json");
  const vaultAddress = deploymentInfo.contracts.DailyVault.address;
  const userAddress = process.env.USER_ADDRESS || process.argv[2];

  if (!userAddress) {
    throw new Error("请提供用户地址: USER_ADDRESS=0x... 或作为命令行参数");
  }

  const userAddr = ethers.utils.getAddress(userAddress);
  console.log("目标用户地址:", userAddr);
  console.log("DailyVault:", vaultAddress);
  console.log("");

  const vault = await hre.ethers.getContractAt("DailyVault", vaultAddress, signer);

  // 检查用户投资记录
  console.log("🔍 检查用户投资记录...");
  try {
    const investment = await vault.getUserInvestment(userAddr);
    console.log("   初始投入(USDT):", ethers.utils.formatUnits(investment.initialUsdt, 18));
    console.log("   剩余金额(USDT):", ethers.utils.formatUnits(investment.remainingAmount, 18));
    console.log("   是否激活:", investment.isActive ? "✅ 是" : "❌ 否");
    
    if (!investment.isActive) {
      throw new Error("用户没有激活的投资记录");
    }
    if (investment.remainingAmount.eq(0)) {
      throw new Error("用户剩余金额为0，无法补仓");
    }
  } catch (e) {
    console.error("   ❌ 检查失败:", e?.message || e);
    throw e;
  }

  // 查询应该补仓的金额
  console.log("🔍 查询应补仓金额...");
  const dailyBuyAmount = await vault.calculateDailyBuyAmount(userAddr);
  console.log("   应补仓金额(USDT):", ethers.utils.formatUnits(dailyBuyAmount, 18));
  
  if (dailyBuyAmount.eq(0)) {
    console.log("   ⚠️  补仓金额为0，但将尝试使用 debugForceDailyBuy（绕过24小时限制）");
  }

  // orderIndex 用于链上事件/补仓追踪
  const orderIndex = process.env.ORDER_INDEX 
    ? process.env.ORDER_INDEX.trim() 
    : `${Math.floor(Date.now() / 1000)}`;

  console.log("   订单索引:", orderIndex);
  console.log("");

  // 选择使用哪个函数
  const useDebug = process.env.USE_DEBUG === "true" || dailyBuyAmount.eq(0);
  const functionName = useDebug ? "debugForceDailyBuy" : "executeDailyBuy";

  console.log(`🚀 执行补仓: ${functionName}...`);
  console.log("   注意：debugForceDailyBuy 会绕过24小时限制，仅用于测试");
  console.log("");

  try {
    let tx;
    // 估算 gas，并设置一个安全的上限（增加 50% 的缓冲）
    let estimatedGas;
    try {
      estimatedGas = await vault.estimateGas[useDebug ? "debugForceDailyBuy" : "executeDailyBuy"](
        userAddr, 
        orderIndex
      );
      console.log(`   估算 Gas: ${estimatedGas.toString()}`);
    } catch (e) {
      console.log("   ⚠️  Gas 估算失败，使用固定值 800000");
      estimatedGas = ethers.BigNumber.from(800000);
    }
    
    const gasLimit = estimatedGas.mul(150).div(100); // 增加 50% 缓冲
    console.log(`   设置 Gas Limit: ${gasLimit.toString()} (增加50%缓冲)`);
    console.log("");

    if (useDebug) {
      tx = await vault.debugForceDailyBuy(userAddr, orderIndex, {
        gasLimit: gasLimit
      });
    } else {
      tx = await vault.executeDailyBuy(userAddr, orderIndex, {
        gasLimit: gasLimit
      });
    }

    await waitTx(tx, `DailyVault.${functionName}`);

    console.log("");
    console.log("✅ 补仓成功！");
    console.log("   交易哈希:", tx.hash);
    console.log("   用户地址:", userAddr);
    console.log("   订单索引:", orderIndex);
    console.log("");
    console.log("📝 接下来：");
    console.log("   1. 在 BscScan 查看交易详情");
    console.log("   2. 等待后端监听服务扫描到这笔交易");
    console.log("   3. 检查 daily_buy_order 表是否有新记录");
    console.log("   4. 检查 purchase_record 表是否有新记录");
  } catch (e) {
    console.error("❌ 补仓失败:", e?.message || e);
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

