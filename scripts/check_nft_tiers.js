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

  console.log("============================================");
  console.log("🔍 检查 NFT Tiers 配置");
  console.log("============================================");
  console.log("Token98k:", token98kAddress);
  console.log("");

  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const token98k = new ethers.Contract(token98kAddress, Token98kArtifact.abi, signer);

  // 检查 NFT 合约
  const nftContract = await token98k.nftContract();
  console.log("NFT合约地址:", nftContract);
  
  if (nftContract === ethers.constants.AddressZero) {
    console.log("⚠️  NFT 合约未设置，_maybeMintNft 会返回 0（不会失败）");
    return;
  }

  // 检查 nftTiers 长度（这是一个数组，我们需要通过事件或其他方式获取）
  // 由于 nftTiers 是私有变量，我们无法直接读取，但可以通过事件或调用 updateNftTier 来推断
  
  console.log("");
  console.log("💡 提示：");
  console.log("   NFT tiers 配置无法直接读取（私有变量）");
  console.log("   如果 NFT mint 失败，可能的原因：");
  console.log("   1. tokenId 已存在（Token already minted）");
  console.log("   2. nftTiers[index].remaining == 0（没有剩余的 NFT）");
  console.log("   3. nftTiers[index].price == 0（价格未设置）");
  console.log("   4. tokenId 超出范围（Invalid tokenId）");
  console.log("");
  console.log("   建议：");
  console.log("   1. 检查 NFT 合约中已 mint 的 tokenId");
  console.log("   2. 检查 nftTiers 配置是否正确");
  console.log("   3. 如果 NFT mint 是问题，可以临时禁用 NFT mint（修改合约）");
}

main().catch((e) => {
  console.error("❌ 脚本执行失败:", e);
  process.exitCode = 1;
});

