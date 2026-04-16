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
  // 直接使用 ethers 创建 provider，避免 Hardhat 的网络检测问题
  const { PRIVATE_KEY, BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

  if (!PRIVATE_KEY) {
    throw new Error("Missing PRIVATE_KEY in .env");
  }

  if (!BSC_MAINNET_RPC) {
    throw new Error("Missing BSC_MAINNET_RPC in .env");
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
  console.log("💰 发放推荐奖励（链下管理）");
  console.log("============================================");
  console.log("操作账户:", signerAddr);
  console.log("");

  const tokenAddress = mustEnv("TOKEN_ADDRESS");
  const referrer = mustEnv("REFERRER_ADDRESS"); // 推荐人地址
  const buyer = mustEnv("BUYER_ADDRESS"); // 购买者地址
  const buyAmount = mustEnv("BUY_AMOUNT"); // 购买金额（BNB，例如：0.1）
  const rewardAmount = process.env.REWARD_AMOUNT; // 奖励金额（BNB，可选，默认按1%计算）

  console.log("Token98k 地址:", tokenAddress);
  console.log("推荐人地址:", referrer);
  console.log("购买者地址:", buyer);
  console.log("购买金额:", buyAmount, "BNB");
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

  // 计算奖励金额（如果未指定，按1%计算）
  let rewardWei;
  if (rewardAmount) {
    rewardWei = ethers.utils.parseEther(rewardAmount);
  } else {
    // 默认按购买金额的1%计算
    const buyWei = ethers.utils.parseEther(buyAmount);
    rewardWei = buyWei.div(100); // 1%
    console.log("奖励金额（自动计算1%）:", ethers.utils.formatEther(rewardWei), "BNB");
  }

  const buyWei = ethers.utils.parseEther(buyAmount);

  // 检查合约余额
  const contractBalance = await provider.getBalance(tokenAddress);
  if (contractBalance.lt(rewardWei)) {
    throw new Error(`合约余额不足: ${ethers.utils.formatEther(contractBalance)} BNB < ${ethers.utils.formatEther(rewardWei)} BNB`);
  }

  console.log("正在发放推荐奖励...");
  await waitTx(
    await token.distributeReferralReward(referrer, buyer, buyWei, rewardWei),
    "distributeReferralReward"
  );

  console.log("");
  console.log("============================================");
  console.log("✅ 推荐奖励发放完成！");
  console.log("============================================");
  console.log("推荐人:", referrer);
  console.log("奖励金额:", ethers.utils.formatEther(rewardWei), "BNB");
}

main().catch((e) => {
  console.error("❌ 错误:", e.message || e);
  if (e.reason) {
    console.error("原因:", e.reason);
  }
  process.exitCode = 1;
});

