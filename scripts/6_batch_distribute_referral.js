const hre = require("hardhat");
const { ethers } = require("hardhat");

async function waitTx(tx, label) {
  process.stdout.write(`${label}... `);
  const receipt = await tx.wait();
  console.log(`✅ ok (tx=${receipt.transactionHash})`);
  return receipt;
}

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function main() {
  // 直接使用 ethers 创建 provider
  const { PRIVATE_KEY, BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;
  
  if (!PRIVATE_KEY || !BSC_MAINNET_RPC) {
    throw new Error("Missing PRIVATE_KEY or BSC_MAINNET_RPC in .env");
  }

  // 创建自定义 provider（使用 StaticJsonRpcProvider 避免 ENS 解析）
  // 注意：只传递 chainId，不传递 name，避免触发 ENS 解析
  const provider = new ethers.providers.StaticJsonRpcProvider(
    {
      url: BSC_MAINNET_RPC,
      headers: BSC_RPC_API_KEY ? {
        "x-api-key": BSC_RPC_API_KEY,
        "accept": "application/json",
        "content-type": "application/json"
      } : {}
    },
    56 // 只传递 chainId，不传递对象
  );

  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  const signerAddr = await signer.getAddress();
  
  console.log("============================================");
  console.log("💰 批量发放推荐奖励（链下管理）");
  console.log("============================================");
  console.log("操作账户:", signerAddr);
  console.log("");

  const tokenAddress = mustEnv("TOKEN_ADDRESS");
  
  // 从环境变量读取批量数据（JSON格式）
  // 格式：REFERRAL_DATA='[{"referrer":"0x...","buyer":"0x...","buyAmount":"0.1","rewardAmount":"0.001"}]'
  const referralDataRaw = mustEnv("REFERRAL_DATA");
  let referralData;
  try {
    referralData = JSON.parse(referralDataRaw);
  } catch (e) {
    throw new Error(`Invalid REFERRAL_DATA JSON: ${e.message}`);
  }

  if (!Array.isArray(referralData) || referralData.length === 0) {
    throw new Error("REFERRAL_DATA must be a non-empty array");
  }

  console.log(`准备发放 ${referralData.length} 笔推荐奖励...`);
  console.log("");

  // 获取合约 ABI
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const token = new ethers.Contract(tokenAddress, Token98kArtifact.abi, signer);

  // 检查是否为 admin
  const isAdmin = await token.admin(signerAddr);
  if (!isAdmin) {
    throw new Error(`Signer ${signerAddr} is not an admin`);
  }
  console.log("✅ Admin 权限验证通过");
  console.log("");

  // 准备批量数据
  const referrers = [];
  const buyers = [];
  const buyAmounts = [];
  const rewardAmounts = [];
  let totalReward = ethers.BigNumber.from(0);

  for (let i = 0; i < referralData.length; i++) {
    const item = referralData[i];
    if (!item.referrer || !item.buyer || !item.buyAmount) {
      throw new Error(`Invalid data at index ${i}: missing referrer, buyer, or buyAmount`);
    }

    referrers.push(item.referrer);
    buyers.push(item.buyer);
    
    const buyWei = ethers.utils.parseEther(item.buyAmount);
    buyAmounts.push(buyWei);

    // 计算奖励金额（如果指定了 rewardAmount 则使用，否则按1%计算）
    let rewardWei;
    if (item.rewardAmount) {
      rewardWei = ethers.utils.parseEther(item.rewardAmount);
    } else {
      rewardWei = buyWei.div(100); // 1%
    }
    rewardAmounts.push(rewardWei);
    totalReward = totalReward.add(rewardWei);

    console.log(`  ${i + 1}. ${item.buyer} -> ${item.referrer}: ${ethers.utils.formatEther(rewardWei)} BNB`);
  }

  console.log("");
  console.log("总奖励金额:", ethers.utils.formatEther(totalReward), "BNB");

  // 检查合约余额
  const contractBalance = await provider.getBalance(tokenAddress);
  if (contractBalance.lt(totalReward)) {
    throw new Error(`合约余额不足: ${ethers.utils.formatEther(contractBalance)} BNB < ${ethers.utils.formatEther(totalReward)} BNB`);
  }

  console.log("正在批量发放推荐奖励...");
  await waitTx(
    await token.batchDistributeReferralReward(referrers, buyers, buyAmounts, rewardAmounts),
    "batchDistributeReferralReward"
  );

  console.log("");
  console.log("============================================");
  console.log("✅ 批量推荐奖励发放完成！");
  console.log("============================================");
  console.log("发放数量:", referralData.length);
  console.log("总奖励金额:", ethers.utils.formatEther(totalReward), "BNB");
}

main().catch((e) => {
  console.error("❌ 错误:", e.message || e);
  if (e.reason) {
    console.error("原因:", e.reason);
  }
  process.exitCode = 1;
});

