const hre = require("hardhat");
const { ethers } = require("ethers");
const axios = require("axios");

async function main() {
  const { BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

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

  const signer = new ethers.Wallet(ethers.utils.hexlify(ethers.utils.randomBytes(32)), provider);

  // 从部署信息读取合约地址
  const deploymentInfo = require("../deployments/bsc-56-latest.json");
  const token98kAddress = deploymentInfo.contracts.Token98k.address;
  const vaultAddress = deploymentInfo.contracts.DailyVault.address;
  const userAddress = process.env.USER_ADDRESS || process.argv[2] || "0x8c2eC7Ff0d99167024190B6F48e60960740F5CeE";
  const userAddr = ethers.utils.getAddress(userAddress);

  console.log("============================================");
  console.log("🔍 模拟 dailyBuy 计算");
  console.log("============================================");
  console.log("Token98k:", token98kAddress);
  console.log("用户地址:", userAddr);
  console.log("");

  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const token98k = new ethers.Contract(token98kAddress, Token98kArtifact.abi, signer);

  // 模拟发送的 ETH 数量（从之前的交易看，大约是 0.002388 BNB）
  const testEthAmount = ethers.utils.parseEther("0.00238805626656718");
  
  console.log("🔍 模拟计算（假设发送", ethers.utils.formatEther(testEthAmount), "BNB）...");
  console.log("");

  // 1. 检查当前合约状态
  const currentBalance = await provider.getBalance(token98kAddress);
  const currentTokenBalance = await token98k.balanceOf(token98kAddress);
  const minValue = await token98k.minValue();
  const isWhitelisted = await token98k._feeWhiteList(userAddr);

  console.log("1. 当前合约状态:");
  console.log("   - ETH余额:", ethers.utils.formatEther(currentBalance), "BNB");
  console.log("   - 代币余额:", ethers.utils.formatUnits(currentTokenBalance, 18));
  console.log("   - 最小购买金额:", ethers.utils.formatEther(minValue), "BNB");
  console.log("   - 用户是否在白名单:", isWhitelisted ? "✅ 是" : "❌ 否");
  console.log("");

  // 2. 检查金额是否满足最小要求
  if (testEthAmount.lt(minValue)) {
    console.log("⚠️  发送金额小于最小购买金额！");
    console.log("   需要至少:", ethers.utils.formatEther(minValue), "BNB");
  } else {
    console.log("✅ 金额满足最小要求");
  }
  console.log("");

  // 3. 模拟计算（白名单用户）
  console.log("2. 模拟计算（白名单用户，不扣税）:");
  const buyValue = testEthAmount; // 白名单用户，buyTaxValue = 0, referralReward = 0
  console.log("   - buyValue:", ethers.utils.formatEther(buyValue), "BNB");
  
  // 模拟计算后的余额
  const simulatedBalance = currentBalance.add(testEthAmount);
  console.log("   - 模拟后的合约ETH余额:", ethers.utils.formatEther(simulatedBalance), "BNB");
  
  // 计算代币数量
  const tokenAmount = buyValue.mul(currentTokenBalance).div(simulatedBalance);
  console.log("   - 计算出的代币数量:", ethers.utils.formatUnits(tokenAmount, 18));
  
  if (tokenAmount.eq(0)) {
    console.log("   ⚠️  计算出的代币数量为 0！这会导致交易失败！");
  } else {
    console.log("   ✅ 代币数量计算正常");
  }
  console.log("");

  // 4. 检查代币余额是否足够
  if (currentTokenBalance.lt(tokenAmount)) {
    console.log("⚠️  合约代币余额不足！");
    console.log("   需要:", ethers.utils.formatUnits(tokenAmount, 18));
    console.log("   实际:", ethers.utils.formatUnits(currentTokenBalance, 18));
  } else {
    console.log("✅ 代币余额充足");
  }
  console.log("");

  console.log("============================================");
  console.log("✅ 模拟完成");
  console.log("============================================");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

