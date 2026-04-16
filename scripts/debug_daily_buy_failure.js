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

  // 创建只读 signer
  const signer = new ethers.Wallet(ethers.utils.hexlify(ethers.utils.randomBytes(32)), provider);

  // 从部署信息读取合约地址
  const deploymentInfo = require("../deployments/bsc-56-latest.json");
  const vaultAddress = deploymentInfo.contracts.DailyVault.address;
  const token98kAddress = deploymentInfo.contracts.Token98k.address;
  const usdtAddress = deploymentInfo.contracts.DailyVault.usdtAddress;
  const userAddress = process.env.USER_ADDRESS || process.argv[2] || "0x8c2eC7Ff0d99167024190B6F48e60960740F5CeE";
  const callerAddress = process.env.CALLER_ADDRESS || process.argv[3] || "0x8c2eC7Ff0d99167024190B6F48e60960740F5CeE";

  const userAddr = ethers.utils.getAddress(userAddress);
  const callerAddr = ethers.utils.getAddress(callerAddress);

  console.log("============================================");
  console.log("🔍 诊断补仓失败原因");
  console.log("============================================");
  console.log("DailyVault:", vaultAddress);
  console.log("Token98k:", token98kAddress);
  console.log("USDT地址:", usdtAddress);
  console.log("用户地址:", userAddr);
  console.log("调用者地址:", callerAddr);
  console.log("");

  // 获取合约 ABI
  const DailyVaultArtifact = await hre.artifacts.readArtifact("DailyVault");
  const vault = new ethers.Contract(vaultAddress, DailyVaultArtifact.abi, signer);
  
  // USDT 是标准 ERC20，直接用接口
  const usdtABI = [
    "function balanceOf(address owner) view returns (uint256)",
    "function decimals() view returns (uint8)",
    "function allowance(address owner, address spender) view returns (uint256)"
  ];
  const usdt = new ethers.Contract(usdtAddress, usdtABI, signer);

  // 1. 检查权限
  console.log("🔍 1. 检查调用者权限...");
  try {
    const owner = await vault.owner();
    const operator = await vault.operator();
    console.log("   DailyVault.owner:", owner);
    console.log("   DailyVault.operator:", operator);
    console.log("   调用者地址:", callerAddr);
    console.log("   是否为 owner:", callerAddr.toLowerCase() === owner.toLowerCase() ? "✅ 是" : "❌ 否");
    console.log("   是否为 operator:", callerAddr.toLowerCase() === operator.toLowerCase() ? "✅ 是" : "❌ 否");
    
    if (callerAddr.toLowerCase() !== owner.toLowerCase() && callerAddr.toLowerCase() !== operator.toLowerCase()) {
      console.log("   ⚠️  调用者既不是 owner 也不是 operator，无法调用 debugForceDailyBuy");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 2. 检查用户投资记录
  console.log("🔍 2. 检查用户投资记录...");
  try {
    const investment = await vault.getUserInvestment(userAddr);
    console.log("   - 是否激活:", investment.isActive ? "✅ 是" : "❌ 否");
    console.log("   - 剩余金额(USDT):", ethers.utils.formatUnits(investment.remainingAmount, 18));
    
    if (!investment.isActive) {
      console.log("   ⚠️  用户没有激活的投资记录");
    }
    if (investment.remainingAmount.eq(0)) {
      console.log("   ⚠️  用户剩余金额为0");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 3. 检查 DailyVault 的 USDT 余额
  console.log("🔍 3. 检查 DailyVault 的 USDT 余额...");
  try {
    const vaultUsdtBalance = await usdt.balanceOf(vaultAddress);
    const usdtAmount = ethers.utils.formatUnits(vaultUsdtBalance, 18);
    console.log("   - DailyVault USDT余额:", usdtAmount, "USDT");
    
    // 计算需要的 USDT 数量
    const investment = await vault.getUserInvestment(userAddr);
    const buyRate = 80; // 0.8%
    const requiredUsdt = (investment.initialUsdt.mul(buyRate)).div(10000);
    const requiredUsdtFormatted = ethers.utils.formatUnits(requiredUsdt, 18);
    console.log("   - 需要USDT数量:", requiredUsdtFormatted, "USDT");
    
    if (vaultUsdtBalance.lt(requiredUsdt)) {
      console.log("   ⚠️  DailyVault USDT余额不足！");
      console.log("   ⚠️  这是导致补仓失败的主要原因");
    } else {
      console.log("   ✅ USDT余额充足");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 4. 检查 Token98k 是否已设置
  console.log("🔍 4. 检查 Token98k 合约地址...");
  try {
    const token98k = await vault.token98k();
    console.log("   - Token98k地址:", token98k);
    if (token98k === ethers.constants.AddressZero) {
      console.log("   ⚠️  Token98k 地址未设置");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 5. 检查 USDT 授权状态
  console.log("🔍 5. 检查 USDT 授权状态...");
  try {
    const investment = await vault.getUserInvestment(userAddr);
    const buyRate = 80;
    const usdtAmount = (investment.initialUsdt.mul(buyRate)).div(10000);
    const routerAddress = await vault.routerAddress();
    
    const allowance = await usdt.allowance(vaultAddress, routerAddress);
    console.log("   - 需要USDT数量:", ethers.utils.formatUnits(usdtAmount, 18), "USDT");
    console.log("   - 当前授权额度:", ethers.utils.formatUnits(allowance, 18), "USDT");
    console.log("   - Router地址:", routerAddress);
    
    if (allowance.lt(usdtAmount)) {
      console.log("   ⚠️  授权额度不足！需要先授权");
    } else {
      console.log("   ✅ 授权额度充足");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 6. 检查失败的交易详情（从 BscScan）
  console.log("🔍 6. 失败的交易信息...");
  const failedTxHash = "0x3d6309bda4914b44de9adb96161ccceada7c48f25a409e6ca4b8edd43714c299";
  console.log("   交易哈希:", failedTxHash);
  console.log("   请在 BscScan 查看详情: https://bscscan.com/tx/" + failedTxHash);
  console.log("   注意查看 'Input Data' 和 'Revert Reason'（如果有）");
  console.log("");

  console.log("============================================");
  console.log("✅ 诊断完成");
  console.log("============================================");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

