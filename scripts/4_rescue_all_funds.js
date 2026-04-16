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
  console.log("💰 回收所有合约资金");
  console.log("============================================");
  console.log("操作账户:", signerAddr);
  console.log("");

  // 获取合约地址
  const tokenAddress = mustEnv("TOKEN_ADDRESS");
  const vaultAddress = mustEnv("VAULT_ADDRESS");
  const to = process.env.TO || signerAddr;

  console.log("Token98k 地址:", tokenAddress);
  console.log("DailyVault 地址:", vaultAddress);
  console.log("接收地址:", to);
  console.log("");

  // 获取合约 ABI
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const DailyVaultArtifact = await hre.artifacts.readArtifact("DailyVault");

  const token = new ethers.Contract(tokenAddress, Token98kArtifact.abi, signer);
  const vault = new ethers.Contract(vaultAddress, DailyVaultArtifact.abi, signer);

  // 检查 owner 权限
  const tokenOwner = await token.owner();
  const vaultOwner = await vault.owner();
  
  if (tokenOwner.toLowerCase() !== signerAddr.toLowerCase()) {
    throw new Error(`Token98k: Signer ${signerAddr} is not the owner. Owner is ${tokenOwner}`);
  }
  if (vaultOwner.toLowerCase() !== signerAddr.toLowerCase()) {
    throw new Error(`DailyVault: Signer ${signerAddr} is not the owner. Owner is ${vaultOwner}`);
  }
  console.log("✅ Owner 权限验证通过");
  console.log("");

  // ========== 回收 Token98k 资金 ==========
  console.log("📦 检查 Token98k 合约余额...");
  const tokenBnbBalance = await provider.getBalance(tokenAddress);
  console.log("  BNB 余额:", ethers.utils.formatEther(tokenBnbBalance), "BNB");

  if (tokenBnbBalance.gt(0)) {
    console.log("  正在回收 Token98k 的 BNB...");
    await waitTx(await token.rescueAllETH(to), "Token98k.rescueAllETH");
  } else {
    console.log("  ⚠️  Token98k 没有 BNB 余额");
  }
  console.log("");

  // ========== 回收 DailyVault 资金 ==========
  console.log("📦 检查 DailyVault 合约余额...");
  const vaultBnbBalance = await provider.getBalance(vaultAddress);
  console.log("  BNB 余额:", ethers.utils.formatEther(vaultBnbBalance), "BNB");

  if (vaultBnbBalance.gt(0)) {
    console.log("  正在回收 DailyVault 的 BNB...");
    await waitTx(await vault.rescueAllETH(to), "DailyVault.rescueAllETH");
  } else {
    console.log("  ⚠️  DailyVault 没有 BNB 余额");
  }

  // 检查 USDT 余额
  const usdtAddress = await vault.usdtToken();
  const usdtAbi = ["function balanceOf(address) view returns (uint256)"];
  const usdtToken = new ethers.Contract(usdtAddress, usdtAbi, provider);
  const vaultUsdtBalance = await usdtToken.balanceOf(vaultAddress);
  
  console.log("  USDT 地址:", usdtAddress);
  console.log("  USDT 余额:", ethers.utils.formatUnits(vaultUsdtBalance, 18), "USDT");
  
  if (vaultUsdtBalance.gt(0)) {
    console.log("  正在回收 DailyVault 的 USDT...");
    await waitTx(await vault.rescueAllToken(usdtAddress, to), "DailyVault.rescueAllToken");
  } else {
    console.log("  ⚠️  DailyVault 没有 USDT 余额");
  }

  console.log("");
  console.log("============================================");
  console.log("✅ 所有资金回收完成！");
  console.log("============================================");
  console.log("接收地址:", to);
}

main().catch((e) => {
  console.error("❌ 错误:", e.message || e);
  if (e.reason) {
    console.error("原因:", e.reason);
  }
  process.exitCode = 1;
});

