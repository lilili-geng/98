const hre = require("hardhat");
const { ethers } = require("hardhat");
const { saveDeploymentInfo, saveLatestDeployment } = require("./save_deployment");

// Hardhat + ethers v5/v6 compatibility helpers
async function waitDeployed(contract) {
  if (typeof contract.waitForDeployment === "function") {
    await contract.waitForDeployment();
    return;
  }
  if (typeof contract.deployed === "function") {
    await contract.deployed();
    return;
  }
  throw new Error("Unknown contract deployment API");
}

async function getDeployedAddress(contract) {
  if (typeof contract.getAddress === "function") {
    return await contract.getAddress();
  }
  if (contract.address) {
    return contract.address;
  }
  throw new Error("Unknown contract address API");
}

async function waitTx(tx, label) {
  process.stdout.write(`${label}... `);
  const receipt = await tx.wait();
  console.log(`✅ ok (tx=${receipt.transactionHash})`);
  return receipt;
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

  // 创建 signer
  const deployer = new ethers.Wallet(PRIVATE_KEY, provider);
  const deployerAddress = await deployer.getAddress();

  console.log("============================================");
  console.log("🚀 开始部署合约");
  console.log("============================================");
  console.log("部署账户:", deployerAddress);
  console.log("网络: bsc (chainId: 56)");
  console.log("");

  // 参数配置
  const name = process.env.TOKEN_NAME || "TokenKKS";
  const symbol = process.env.TOKEN_SYMBOL || "TKS";
  const decimals = parseInt(process.env.TOKEN_DECIMALS || "18", 10);
  const totalSupply = parseInt(process.env.TOTAL_SUPPLY || "1000000", 10);
  const receiveAmount = parseInt(process.env.RECEIVE_AMOUNT || "50000", 10);
  const coolingBlock = parseInt(process.env.COOLING_BLOCK || "1", 10);
  const minBuyBnb = process.env.MIN_BUY_BNB;

  // 验证参数
  if (Number.isNaN(decimals) || decimals < 0 || decimals > 18) {
    throw new Error(`Invalid TOKEN_DECIMALS=${process.env.TOKEN_DECIMALS}`);
  }
  if (Number.isNaN(totalSupply) || totalSupply <= 0) {
    throw new Error(`Invalid TOTAL_SUPPLY=${process.env.TOTAL_SUPPLY}`);
  }
  if (Number.isNaN(receiveAmount) || receiveAmount < 0 || receiveAmount > totalSupply) {
    throw new Error(`Invalid RECEIVE_AMOUNT=${process.env.RECEIVE_AMOUNT}`);
  }

  // 地址配置
  const receiver = deployerAddress;
  const routerAddress = process.env.ROUTER_ADDRESS;
  const usdtToken = process.env.USDT_ADDRESS;

  if (!routerAddress || !usdtToken) {
    throw new Error("❌ 错误: 未在 .env 文件中找到 ROUTER_ADDRESS 或 USDT_ADDRESS");
  }

  console.log("配置信息:");
  console.log("  Token名称:", name);
  console.log("  Token符号:", symbol);
  console.log("  总供应量:", totalSupply);
  console.log("  接收数量:", receiveAmount);
  console.log("  Router地址:", routerAddress);
  console.log("  USDT地址:", usdtToken);
  console.log("");

  const purchaseReceiver = deployerAddress;
  const nftBaseURI = process.env.NFT_BASE_URI ||
    "https://copper-wonderful-marten-98.mypinata.cloud/ipfs/bafybeif2uip2xhphzt3ck5xlc6gqhvzpg5j22lsrt72h2gj2xar54t55f4/";

  // 白名单地址
  const whitelistRaw = process.env.WHITELIST_ADDRS || process.env.WHITELIST_ADDR || "";
  const whitelistAddrs = whitelistRaw.split(",").map((s) => s.trim()).filter(Boolean);

  // 获取合约 ABI（使用 Hardhat artifacts）
  const Nft98kArtifact = await hre.artifacts.readArtifact("Nft98k");
  const NormalPoolArtifact = await hre.artifacts.readArtifact("NormalNftDividendPool");
  const NodePoolArtifact = await hre.artifacts.readArtifact("NodeNftDividendPool");
  const DailyVaultArtifact = await hre.artifacts.readArtifact("DailyVault");
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");

  // 1. 部署 NFT 合约
  console.log("📦 正在部署 NFT 合约...");
  const Nft = new ethers.ContractFactory(Nft98kArtifact.abi, Nft98kArtifact.bytecode, deployer);
  const nft = await Nft.deploy("98K NFT", "98KNFT", nftBaseURI);
  await waitDeployed(nft);
  const nftAddress = await getDeployedAddress(nft);
  console.log("✅ NFT 合约已部署:", nftAddress);

  // 2. 部署分红池合约
  console.log("📦 正在部署普通NFT分红池...");
  const NormalPool = new ethers.ContractFactory(NormalPoolArtifact.abi, NormalPoolArtifact.bytecode, deployer);
  const normalPool = await NormalPool.deploy(nftAddress);
  await waitDeployed(normalPool);
  const normalPoolAddress = await getDeployedAddress(normalPool);
  console.log("✅ 普通NFT分红池已部署:", normalPoolAddress);

  console.log("📦 正在部署节点NFT分红池...");
  const NodePool = new ethers.ContractFactory(NodePoolArtifact.abi, NodePoolArtifact.bytecode, deployer);
  const nodePool = await NodePool.deploy(nftAddress);
  await waitDeployed(nodePool);
  const nodePoolAddress = await getDeployedAddress(nodePool);
  console.log("✅ 节点NFT分红池已部署:", nodePoolAddress);

  // 3. 部署 DailyVault 金库
  console.log("📦 正在部署 DailyVault 金库...");
  const Vault = new ethers.ContractFactory(DailyVaultArtifact.abi, DailyVaultArtifact.bytecode, deployer);
  const vault = await Vault.deploy(
    deployerAddress, // operator
    usdtToken,
    routerAddress
  );
  await waitDeployed(vault);
  const vaultAddress = await getDeployedAddress(vault);
  console.log("✅ DailyVault 已部署:", vaultAddress);

  // 4. 部署 Token98k
  console.log("📦 正在部署 Token98k...");
  const fundAddress = vaultAddress;
  const Token = new ethers.ContractFactory(Token98kArtifact.abi, Token98kArtifact.bytecode, deployer);
  const token = await Token.deploy(
    name, symbol, decimals, totalSupply, receiveAmount, coolingBlock,
    receiver, fundAddress, routerAddress, usdtToken,
    normalPoolAddress, nodePoolAddress, purchaseReceiver,
    nftAddress, vaultAddress
  );
  await waitDeployed(token);
  const tokenAddress = await getDeployedAddress(token);
  console.log("✅ Token98k 已部署:", tokenAddress);

  // 5. 配置关联
  console.log("");
  console.log("🔧 正在配置合约关联...");

  await waitTx(await vault.setTokenContract(tokenAddress), "设置 Vault 目标 Token");
  await waitTx(await nft.setToken98kContract(tokenAddress), "授权 NFT 铸造权限");

  const backendOperator = process.env.BACKEND_OPERATOR || deployerAddress;
  await waitTx(await normalPool.setOperator(backendOperator), "设置普通NFT分红池 operator");
  await waitTx(await nodePool.setOperator(backendOperator), "设置节点NFT分红池 operator");

  // 设置白名单
  if (whitelistAddrs.length > 0) {
    console.log("设置白名单地址:", whitelistAddrs);
    await waitTx(await nft.batchSetWhitelist(whitelistAddrs, true), "设置 NFT 白名单");
    await waitTx(await token.batchSetFeeWhiteList(whitelistAddrs, true), "设置 Token 白名单");
  }

  // 设置最低购买金额
  if (minBuyBnb) {
    const minWei = ethers.utils.parseEther(minBuyBnb);
    await waitTx(await token.setMinValue(minWei), "设置最低购买金额");
  }

  console.log("");
  console.log("============================================");
  console.log("✅ 部署完成！");
  console.log("============================================");
  console.log("Token98k:", tokenAddress);
  console.log("NFT 合约:", nftAddress);
  console.log("普通NFT分红池:", normalPoolAddress);
  console.log("节点NFT分红池:", nodePoolAddress);
  console.log("DailyVault:", vaultAddress);
  console.log("操作员地址:", deployerAddress);
  console.log("后端操作员:", backendOperator);
  console.log("============================================");

  // 保存部署信息
  const network = await provider.getNetwork();
  const networkName = `bsc-${network.chainId}`;

  const deploymentInfo = {
    network: {
      name: networkName,
      chainId: network.chainId.toString(),
    },
    deployer: deployerAddress,
    deployedAt: new Date().toISOString(),
    contracts: {
      Token98k: { address: tokenAddress, name, symbol, decimals, totalSupply, receiveAmount, coolingBlock },
      Nft98k: { address: nftAddress, baseURI: nftBaseURI },
      NormalNftDividendPool: { address: normalPoolAddress, nftAddress },
      NodeNftDividendPool: { address: nodePoolAddress, nftAddress },
      DailyVault: { address: vaultAddress, operator: deployerAddress, usdtAddress: usdtToken, routerAddress, token98kAddress: tokenAddress },
    },
    operator: { scriptOperator: deployerAddress, backendOperator },
    configuration: {
      routerAddress, usdtAddress: usdtToken, minBuyBnb: minBuyBnb || null,
      whitelistAddresses: whitelistAddrs.length > 0 ? whitelistAddrs : null,
      nftBaseURI,
    },
  };

  saveDeploymentInfo(deploymentInfo, networkName);
  saveLatestDeployment(deploymentInfo, networkName);

  console.log("✅ 部署信息已保存到 deployments/ 目录");
}

main().catch((error) => {
  console.error("❌ 部署失败:", error);
  process.exitCode = 1;
});

