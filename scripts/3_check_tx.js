const hre = require("hardhat");
const { ethers } = require("ethers");

function mustEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function main() {
  // 直接使用 ethers 创建 provider，避免 Hardhat 的网络检测问题
  const { BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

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

  const txHash = mustEnv("TX_HASH");
  console.log("============================================");
  console.log("🔍 检查交易状态");
  console.log("============================================");
  console.log("交易哈希:", txHash);
  console.log("网络: bsc (chainId: 56)");
  console.log("");

  try {
    // 获取交易信息
    const tx = await provider.getTransaction(txHash);
    if (!tx) {
      console.log("❌ 交易不存在或尚未被打包");
      return;
    }

    console.log("交易信息:");
    console.log("  发送方:", tx.from);
    console.log("  接收方:", tx.to || "(合约创建)");
    console.log("  金额:", ethers.utils.formatEther(tx.value || 0), "BNB");
    console.log("  Gas Limit:", tx.gasLimit.toString());
    console.log("  Gas Price:", ethers.utils.formatUnits(tx.gasPrice || 0, "gwei"), "Gwei");
    console.log("  区块号:", tx.blockNumber || "(待打包)");
    console.log("");

    // 获取交易回执
    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt) {
      console.log("⏳ 交易已提交，等待打包...");
      console.log("   查看链接:", `https://bscscan.com/tx/${txHash}`);
      return;
    }

    console.log("交易回执:");
    console.log("  状态:", receipt.status === 1 ? "✅ 成功" : "❌ 失败");
    console.log("  区块号:", receipt.blockNumber);
    console.log("  区块哈希:", receipt.blockHash);
    console.log("  Gas 使用量:", receipt.gasUsed.toString());
    console.log("  实际 Gas 费用:", ethers.utils.formatEther(receipt.gasUsed.mul(tx.gasPrice || 0)), "BNB");
    console.log("");

    if (receipt.status === 1) {
      console.log("✅ 交易成功执行");
      if (receipt.logs.length > 0) {
        console.log("  事件数量:", receipt.logs.length);
      }
    } else {
      console.log("❌ 交易执行失败");
    }

    console.log("");
    console.log("查看链接:");
    console.log(`  BSCScan: https://bscscan.com/tx/${txHash}`);
    console.log(`  区块: https://bscscan.com/block/${receipt.blockNumber}`);

  } catch (error) {
    console.error("❌ 检查交易失败:", error.message);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error("❌ 错误:", e);
  process.exitCode = 1;
});

