const hre = require("hardhat");
const { ethers } = require("ethers");
const axios = require("axios");
require("dotenv").config();

async function main() {
  const txHash = process.env.TX_HASH || "0x4fbd012c540724fa2c0ef22c643b3c5483ef7ae344f2abce6e2f294512d92c65";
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

  console.log("============================================");
  console.log("📊 解析交易日志");
  console.log("============================================");
  console.log("交易哈希:", txHash);
  console.log("");

  const receipt = await provider.getTransactionReceipt(txHash);
  
  console.log("✅ 交易状态:", receipt.status === 1 ? "成功" : "失败");
  console.log("📝 日志数量:", receipt.logs.length);
  console.log("⛽ Gas Used:", receipt.gasUsed.toString());
  console.log("");

  // 读取合约 ABI
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const DailyVaultArtifact = await hre.artifacts.readArtifact("DailyVault");
  const Nft98kArtifact = await hre.artifacts.readArtifact("Nft98k");

  const token98kInterface = new ethers.utils.Interface(Token98kArtifact.abi);
  const vaultInterface = new ethers.utils.Interface(DailyVaultArtifact.abi);
  const nftInterface = new ethers.utils.Interface(Nft98kArtifact.abi);

  // 合约地址
  const token98kAddr = "0x0C08AD79EB1003a53B5e0ceE7136ecE6CD67d9cD".toLowerCase();
  const vaultAddr = "0x49dDf131953015E91cD78aD68dD19749fb145801".toLowerCase();
  const nftAddr = "0x700543C02e4093cb08C406BFC7CaD9B380b226Bb".toLowerCase();

  console.log("📋 解析事件:");
  console.log("");

  let eventCount = 0;
  for (let i = 0; i < receipt.logs.length; i++) {
    const log = receipt.logs[i];
    const logAddr = log.address.toLowerCase();
    
    try {
      let parsed;
      let contractName = "";
      
      if (logAddr === token98kAddr) {
        parsed = token98kInterface.parseLog(log);
        contractName = "Token98k";
      } else if (logAddr === vaultAddr) {
        parsed = vaultInterface.parseLog(log);
        contractName = "DailyVault";
      } else if (logAddr === nftAddr) {
        parsed = nftInterface.parseLog(log);
        contractName = "Nft98k";
      }

      if (parsed) {
        eventCount++;
        console.log(`[${eventCount}] ${contractName}.${parsed.name}`);
        console.log(`    地址: ${log.address}`);
        console.log(`    参数:`);
        parsed.args.forEach((arg, idx) => {
          const name = parsed.eventFragment.inputs[idx]?.name || `arg${idx}`;
          let value = arg;
          if (ethers.BigNumber.isBigNumber(arg)) {
            if (name.includes("amount") || name.includes("value") || name.includes("Amount") || name.includes("Value")) {
              value = ethers.utils.formatEther(arg) + " BNB";
            } else if (name.includes("token") || name.includes("Token")) {
              value = ethers.utils.formatUnits(arg, 18);
            } else {
              value = arg.toString();
            }
          } else if (typeof arg === "string" && ethers.utils.isAddress(arg)) {
            value = arg;
          }
          console.log(`      ${name}: ${value}`);
        });
        console.log("");
      }
    } catch (e) {
      // 忽略无法解析的日志（可能是其他合约的事件）
    }
  }

  console.log("============================================");
  console.log(`✅ 解析完成，找到 ${eventCount} 个相关事件`);
  console.log("============================================");
  console.log("");
  console.log("💡 说明:");
  console.log("   如果交易状态是成功，但 BscScan 显示 'execution reverted'，");
  console.log("   可能是 BscScan 检测到了某些内部调用的警告，但交易本身成功了。");
  console.log("   请检查：");
  console.log("   1. 代币是否已转账到用户地址");
  console.log("   2. NFT 是否已 mint");
  console.log("   3. 后端是否记录了这个交易");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

