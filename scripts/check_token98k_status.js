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

  console.log("============================================");
  console.log("🔍 检查 Token98k 合约状态");
  console.log("============================================");
  console.log("Token98k:", token98kAddress);
  console.log("DailyVault:", vaultAddress);
  console.log("");

  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const token98k = new ethers.Contract(token98kAddress, Token98kArtifact.abi, signer);

  // 1. 检查流动性是否已添加
  console.log("🔍 1. 检查流动性状态...");
  try {
    const liquidityAdded = await token98k.liquidityAdded();
    console.log("   - liquidityAdded:", liquidityAdded ? "✅ 是" : "❌ 否");
    if (!liquidityAdded) {
      console.log("   ⚠️  流动性未添加，dailyBuy 会失败！");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 2. 检查最小购买金额
  console.log("🔍 2. 检查最小购买金额...");
  try {
    const minValue = await token98k.minValue();
    console.log("   - minValue:", ethers.utils.formatEther(minValue), "BNB");
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 3. 检查合约 ETH 余额
  console.log("🔍 3. 检查 Token98k 合约 ETH 余额...");
  try {
    const balance = await provider.getBalance(token98kAddress);
    console.log("   - ETH余额:", ethers.utils.formatEther(balance), "BNB");
    if (balance.eq(0)) {
      console.log("   ⚠️  合约 ETH 余额为 0，计算代币数量时可能出错！");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 4. 检查合约代币余额
  console.log("🔍 4. 检查 Token98k 合约代币余额...");
  try {
    const tokenBalance = await token98k.balanceOf(token98kAddress);
    console.log("   - 代币余额:", ethers.utils.formatUnits(tokenBalance, 18));
    if (tokenBalance.eq(0)) {
      console.log("   ⚠️  合约代币余额为 0，无法购买！");
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 5. 检查 DailyVault 是否有权限调用
  console.log("🔍 5. 检查 DailyVault 权限...");
  try {
    const dailyVault = await token98k.dailyVault();
    console.log("   - dailyVault:", dailyVault);
    console.log("   - 是否为 DailyVault:", dailyVault.toLowerCase() === vaultAddress.toLowerCase() ? "✅ 是" : "❌ 否");
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 6. 检查 NFT 合约配置
  console.log("🔍 6. 检查 NFT 合约配置...");
  try {
    const nftContract = await token98k.nftContract();
    console.log("   - NFT合约地址:", nftContract);
    if (nftContract === ethers.constants.AddressZero) {
      console.log("   ⚠️  NFT 合约未设置，_maybeMintNft 会返回 0（不会失败）");
    } else {
      // 检查 NFT tiers 配置
      try {
        // 注意：nftTiers 可能是一个数组，需要检查长度
        // 这里我们只能检查 NFT 合约本身的状态
        const Nft98kArtifact = await hre.artifacts.readArtifact("Nft98k");
        const nft = new ethers.Contract(nftContract, Nft98kArtifact.abi, signer);
        const token98kContract = await nft.token98kContract();
        console.log("   - NFT合约中的Token98k地址:", token98kContract);
        console.log("   - 是否匹配:", token98kContract.toLowerCase() === token98kAddress.toLowerCase() ? "✅ 是" : "❌ 否");
      } catch (e) {
        console.log("   ⚠️  无法检查 NFT 合约详细配置:", e?.message || e);
      }
    }
  } catch (e) {
    console.error("   ❌ 查询失败:", e?.message || e);
  }
  console.log("");

  // 7. 模拟计算代币数量（使用实际发送的金额）
  console.log("🔍 7. 模拟计算代币数量...");
  try {
    const testAmount = ethers.utils.parseEther("0.00238805626656718"); // 从交易记录看
    const ethBalance = await provider.getBalance(token98kAddress);
    const tokenBalance = await token98k.balanceOf(token98kAddress);
    const simulatedBalance = ethBalance.add(testAmount);
    const tokenAmount = testAmount.mul(tokenBalance).div(simulatedBalance);
    console.log("   - 测试金额:", ethers.utils.formatEther(testAmount), "BNB");
    console.log("   - 当前ETH余额:", ethers.utils.formatEther(ethBalance), "BNB");
    console.log("   - 模拟后的ETH余额:", ethers.utils.formatEther(simulatedBalance), "BNB");
    console.log("   - 当前代币余额:", ethers.utils.formatUnits(tokenBalance, 18));
    console.log("   - 计算出的代币数量:", ethers.utils.formatUnits(tokenAmount, 18));
    
    if (tokenAmount.eq(0)) {
      console.log("   ⚠️  计算出的代币数量为 0！这会导致交易失败！");
    } else if (tokenAmount.gt(tokenBalance)) {
      console.log("   ⚠️  计算出的代币数量超过合约余额！");
    } else {
      console.log("   ✅ 代币数量计算正常");
    }
  } catch (e) {
    console.error("   ❌ 计算失败:", e?.message || e);
  }
  console.log("");

  console.log("============================================");
  console.log("✅ 检查完成");
  console.log("============================================");
  console.log("");
  console.log("💡 提示：");
  console.log("   如果 liquidityAdded = false，需要先初始化流动性");
  console.log("   如果合约 ETH 余额为 0，可能需要先添加流动性");
  console.log("   如果合约代币余额为 0，无法购买代币");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

