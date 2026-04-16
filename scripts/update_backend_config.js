const fs = require("fs");
const path = require("path");

/**
 * 更新后端服务的 application.yaml 配置文件
 * 从最新的部署信息中读取合约地址并更新到配置文件中
 */
function main() {
  const deploymentFile = path.join(__dirname, "..", "deployments", "bsc-56-latest.json");
  const backendConfigFile = path.join(__dirname, "..", "..", "swap_98k", "application.yaml");

  // 检查部署文件是否存在
  if (!fs.existsSync(deploymentFile)) {
    console.error("❌ 错误: 找不到部署信息文件:", deploymentFile);
    console.error("   请先运行部署脚本: npm run deploy");
    process.exit(1);
  }

  // 检查后端配置文件是否存在
  if (!fs.existsSync(backendConfigFile)) {
    console.error("❌ 错误: 找不到后端配置文件:", backendConfigFile);
    process.exit(1);
  }

  // 读取部署信息
  let deploymentInfo;
  try {
    const deploymentContent = fs.readFileSync(deploymentFile, "utf8");
    deploymentInfo = JSON.parse(deploymentContent);
  } catch (err) {
    console.error("❌ 读取部署信息失败:", err.message);
    process.exit(1);
  }

  // 读取后端配置文件
  let configContent;
  try {
    configContent = fs.readFileSync(backendConfigFile, "utf8");
  } catch (err) {
    console.error("❌ 读取后端配置文件失败:", err.message);
    process.exit(1);
  }

  // 提取合约地址
  const contracts = deploymentInfo.contracts || {};
  const addresses = {
    token98kAddress: contracts.Token98k?.address,
    dailyVaultAddress: contracts.DailyVault?.address,
    nft98kAddress: contracts.Nft98k?.address,
    normalNftDividendPoolAddress: contracts.NormalNftDividendPool?.address,
    nodeNftDividendPoolAddress: contracts.NodeNftDividendPool?.address,
    operatorAddress: deploymentInfo.operator?.scriptOperator || deploymentInfo.deployer,
  };

  // 验证必需的地址是否存在
  const missing = [];
  if (!addresses.token98kAddress) missing.push("Token98k");
  if (!addresses.dailyVaultAddress) missing.push("DailyVault");
  if (!addresses.nft98kAddress) missing.push("Nft98k");
  if (!addresses.normalNftDividendPoolAddress) missing.push("NormalNftDividendPool");
  if (!addresses.nodeNftDividendPoolAddress) missing.push("NodeNftDividendPool");

  if (missing.length > 0) {
    console.error("❌ 错误: 部署信息中缺少以下合约地址:", missing.join(", "));
    process.exit(1);
  }

  console.log("============================================");
  console.log("📝 更新后端服务配置");
  console.log("============================================");
  console.log("部署信息文件:", deploymentFile);
  console.log("后端配置文件:", backendConfigFile);
  console.log("");

  // 更新配置内容
  let updatedContent = configContent;

  // 更新各个合约地址
  const updates = [
    {
      key: "token98kAddress",
      label: "Token98k",
      address: addresses.token98kAddress,
      pattern: /(\s+token98kAddress:\s*")([^"]+)(")/,
    },
    {
      key: "dailyVaultAddress",
      label: "DailyVault",
      address: addresses.dailyVaultAddress,
      pattern: /(\s+dailyVaultAddress:\s*")([^"]+)(")/,
    },
    {
      key: "nft98kAddress",
      label: "NFT98k",
      address: addresses.nft98kAddress,
      pattern: /(\s+nft98kAddress:\s*")([^"]+)(")/,
    },
    {
      key: "normalNftDividendPoolAddress",
      label: "普通NFT分红池",
      address: addresses.normalNftDividendPoolAddress,
      pattern: /(\s+normalNftDividendPoolAddress:\s*")([^"]+)(")/,
    },
    {
      key: "nodeNftDividendPoolAddress",
      label: "节点NFT分红池",
      address: addresses.nodeNftDividendPoolAddress,
      pattern: /(\s+nodeNftDividendPoolAddress:\s*")([^"]+)(")/,
    },
    {
      key: "operatorAddress",
      label: "操作员地址",
      address: addresses.operatorAddress,
      pattern: /(\s+operatorAddress:\s*")([^"]+)(")/,
    },
  ];

  let hasUpdates = false;
  for (const update of updates) {
    const match = updatedContent.match(update.pattern);
    if (match) {
      const oldAddress = match[2];
      if (oldAddress !== update.address) {
        updatedContent = updatedContent.replace(
          update.pattern,
          `$1${update.address}$3`
        );
        console.log(`✅ ${update.label}: ${oldAddress} -> ${update.address}`);
        hasUpdates = true;
      } else {
        console.log(`⏭️  ${update.label}: 地址未变化 (${update.address})`);
      }
    } else {
      console.warn(`⚠️  ${update.label}: 未找到配置项，跳过更新`);
    }
  }

  // 如果没有更新，直接返回
  if (!hasUpdates) {
    console.log("");
    console.log("ℹ️  所有地址都已是最新，无需更新");
    return;
  }

  // 添加更新注释
  const updateComment = `  # 合约地址已自动更新（${new Date().toISOString().split("T")[0]}）`;
  updatedContent = updatedContent.replace(
    /(# 区块链配置)/,
    `$1\n${updateComment}`
  );

  // 备份原文件
  const backupFile = `${backendConfigFile}.backup.${Date.now()}`;
  try {
    fs.copyFileSync(backendConfigFile, backupFile);
    console.log(`📦 已备份原配置文件: ${backupFile}`);
  } catch (err) {
    console.warn(`⚠️  备份文件失败: ${err.message}`);
  }

  // 写入更新后的配置
  try {
    fs.writeFileSync(backendConfigFile, updatedContent, "utf8");
    console.log("");
    console.log("============================================");
    console.log("✅ 后端配置文件已更新！");
    console.log("============================================");
    console.log("文件路径:", backendConfigFile);
    console.log("备份文件:", backupFile);
    console.log("");
    console.log("📋 更新的合约地址:");
    console.log("  Token98k:", addresses.token98kAddress);
    console.log("  DailyVault:", addresses.dailyVaultAddress);
    console.log("  NFT98k:", addresses.nft98kAddress);
    console.log("  普通NFT分红池:", addresses.normalNftDividendPoolAddress);
    console.log("  节点NFT分红池:", addresses.nodeNftDividendPoolAddress);
    console.log("  操作员地址:", addresses.operatorAddress);
  } catch (err) {
    console.error("❌ 写入配置文件失败:", err.message);
    process.exit(1);
  }
}

main();

