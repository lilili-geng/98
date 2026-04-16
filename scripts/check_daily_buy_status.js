const hre = require("hardhat");
const { ethers } = require("ethers");
const axios = require("axios");

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function main() {
  const { BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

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

  // 使用自定义 provider（支持 Tatum API Key）
  const provider = new ethers.providers.JsonRpcProvider(connection, network);
  provider.pollingInterval = 3000;

  // 禁用 ENS 解析
  provider.resolveName = async (name) => {
    if (ethers.utils.isAddress(name)) return name;
    throw new Error(`ENS resolution not supported on BSC network. Use address instead of: ${name}`);
  };

  // 创建 signer（即使只是读取，也需要 signer）
  // 如果环境变量有 PRIVATE_KEY，使用它；否则创建一个随机 signer（仅用于读取）
  let signer;
  if (process.env.PRIVATE_KEY) {
    signer = new ethers.Wallet(process.env.PRIVATE_KEY, provider);
  } else {
    // 创建一个随机 signer（仅用于读取，不会用于签名交易）
    signer = new ethers.Wallet(ethers.utils.hexlify(ethers.utils.randomBytes(32)), provider);
  }

  // 从部署信息读取合约地址
  const deploymentInfo = require("../deployments/bsc-56-latest.json");
  const vaultAddress = deploymentInfo.contracts.DailyVault.address;
  const token98kAddress = deploymentInfo.contracts.Token98k.address;
  const normalPoolAddress = deploymentInfo.contracts.NormalNftDividendPool.address;
  const nodePoolAddress = deploymentInfo.contracts.NodeNftDividendPool.address;

  console.log("============================================");
  console.log("📊 渐进式补仓状态查询工具");
  console.log("============================================");
  console.log("DailyVault:", vaultAddress);
  console.log("Token98k:", token98kAddress);
  console.log("普通NFT分红池:", normalPoolAddress);
  console.log("节点NFT分红池:", nodePoolAddress);
  console.log("");

  // 获取合约实例（使用 Hardhat artifacts 和自定义 signer）
  const DailyVaultArtifact = await hre.artifacts.readArtifact("DailyVault");
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  
  const vault = new ethers.Contract(vaultAddress, DailyVaultArtifact.abi, signer);
  const token98k = new ethers.Contract(token98kAddress, Token98kArtifact.abi, signer);

  // 1. 查询需要补仓的用户列表
  console.log("🔍 1. 查询需要补仓的用户列表...");
  try {
    const usersNeedingBuy = await vault.getUsersNeedingBuy();
    console.log(`   找到 ${usersNeedingBuy.length} 个需要补仓的用户`);
    if (usersNeedingBuy.length > 0) {
      console.log("   用户地址列表:");
      usersNeedingBuy.forEach((addr, idx) => {
        console.log(`   [${idx + 1}] ${addr}`);
      });
    } else {
      console.log("   ⚠️  当前没有用户需要补仓（可能都未到24小时，或已补完）");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 2. 查询指定用户的投资记录（从命令行参数或环境变量获取）
  const userAddress = process.env.USER_ADDRESS || process.argv[2];
  if (userAddress) {
    const userAddr = ethers.utils.getAddress(userAddress);
    console.log(`🔍 2. 查询用户投资记录: ${userAddr}`);
    try {
      const investment = await vault.getUserInvestment(userAddr);
      console.log("   投资记录:");
      console.log(`   - 初始投入(USDT): ${ethers.utils.formatUnits(investment.initialUsdt, 18)} USDT`);
      console.log(`   - 首次购买时间: ${new Date(Number(investment.firstBuyTime) * 1000).toLocaleString()}`);
      console.log(`   - 首次购买金额(USDT): ${ethers.utils.formatUnits(investment.firstBuyAmount, 18)} USDT`);
      console.log(`   - 已购买总额(USDT): ${ethers.utils.formatUnits(investment.totalBought, 18)} USDT`);
      console.log(`   - 剩余金额(USDT): ${ethers.utils.formatUnits(investment.remainingAmount, 18)} USDT`);
      console.log(`   - 上次补仓时间: ${investment.lastBuyTime.eq(0) ? "未补仓" : new Date(Number(investment.lastBuyTime) * 1000).toLocaleString()}`);
      console.log(`   - 是否激活: ${investment.isActive ? "✅ 是" : "❌ 否"}`);

      // 计算下次可补仓时间
      const lastBuy = investment.lastBuyTime.gt(0) ? investment.lastBuyTime : investment.firstBuyTime;
      const nextBuyTime = lastBuy.add(ethers.BigNumber.from(86400)); // +1 day
      const currentTime = ethers.BigNumber.from(Math.floor(Date.now() / 1000));
      const canBuyNow = currentTime.gte(nextBuyTime);
      
      console.log("");
      console.log("   补仓状态:");
      console.log(`   - 上次购买时间戳: ${lastBuy.toString()}`);
      console.log(`   - 下次可补仓时间: ${new Date(Number(nextBuyTime) * 1000).toLocaleString()}`);
      console.log(`   - 当前时间戳: ${currentTime.toString()}`);
      console.log(`   - 是否可以补仓: ${canBuyNow ? "✅ 是" : "❌ 否（未到24小时）"}`);
      
      if (!canBuyNow) {
        const waitSeconds = Number(nextBuyTime.sub(currentTime));
        const waitHours = Math.floor(waitSeconds / 3600);
        const waitMinutes = Math.floor((waitSeconds % 3600) / 60);
        console.log(`   - 还需等待: ${waitHours}小时 ${waitMinutes}分钟`);
      }

      // 查询应该补仓的金额
      const dailyBuyAmount = await vault.calculateDailyBuyAmount(userAddr);
      console.log(`   - 本次应补仓金额(USDT): ${ethers.utils.formatUnits(dailyBuyAmount, 18)} USDT`);
      if (dailyBuyAmount.eq(0)) {
        console.log("   ⚠️  补仓金额为0（可能未到24小时，或剩余金额为0）");
      }
    } catch (e) {
      console.error("   ❌ 查询失败:", e?.message || e);
    }
    console.log("");

    // 3. 查询用户是否在白名单
    console.log(`🔍 3. 查询用户白名单状态: ${userAddr}`);
    try {
      const isWhitelisted = await token98k._feeWhiteList(userAddr);
      console.log(`   - 是否在白名单: ${isWhitelisted ? "✅ 是（买入不扣税）" : "❌ 否（买入会扣6%税）"}`);
      if (isWhitelisted) {
        console.log("   ⚠️  警告：白名单用户买入不会产生 NftDividendBuyFunded 事件，分红池不会收到BNB");
      }
    } catch (e) {
      console.error("   ❌ 查询失败:", e?.message || e);
    }
    console.log("");

    // 4. 查询用户在 Token98k 的累计购买金额
    console.log(`🔍 4. 查询用户在 Token98k 的累计购买金额: ${userAddr}`);
    try {
      const buyEthAmount = await token98k.buyEthAmount(userAddr);
      console.log(`   - 累计购买BNB: ${ethers.utils.formatEther(buyEthAmount)} BNB`);
    } catch (e) {
      console.error("   ❌ 查询失败:", e?.message || e);
    }
    console.log("");
  } else {
    console.log("⚠️  未指定用户地址，跳过用户详情查询");
    console.log("   使用方法: USER_ADDRESS=0x... node scripts/check_daily_buy_status.js");
    console.log("   或: node scripts/check_daily_buy_status.js 0x...");
    console.log("");
  }

  // 5. 查询分红池余额
  console.log("🔍 5. 查询分红池余额...");
  try {
    const normalPoolBalance = await signer.provider.getBalance(normalPoolAddress);
    const nodePoolBalance = await signer.provider.getBalance(nodePoolAddress);
    console.log(`   - 普通NFT分红池余额: ${ethers.utils.formatEther(normalPoolBalance)} BNB`);
    console.log(`   - 节点NFT分红池余额: ${ethers.utils.formatEther(nodePoolBalance)} BNB`);
    
    if (normalPoolBalance.eq(0) && nodePoolBalance.eq(0)) {
      console.log("   ⚠️  两个分红池余额都为0（可能用户在白名单，或还没有买入/卖出产生税费）");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 6. 查询当前区块信息
  console.log("🔍 6. 查询当前区块信息...");
  try {
    const blockNumber = await signer.provider.getBlockNumber();
    const block = await signer.provider.getBlock(blockNumber);
    console.log(`   - 当前区块号: ${blockNumber}`);
    console.log(`   - 当前区块时间: ${new Date(Number(block.timestamp) * 1000).toLocaleString()}`);
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  console.log("============================================");
  console.log("✅ 查询完成");
  console.log("============================================");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

