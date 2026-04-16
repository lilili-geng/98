const fs = require('fs');
const path = require('path');

/**
 * 从 Hardhat artifacts 复制 ABI 文件到后端服务
 * 并添加版本信息用于版本检查
 */
async function main() {
  const hardhatArtifactsDir = path.join(__dirname, '../artifacts/contracts');
  const backendAbiDir = path.join(__dirname, '../../swap_98k/contracts/abi');

  // 确保后端 ABI 目录存在
  if (!fs.existsSync(backendAbiDir)) {
    fs.mkdirSync(backendAbiDir, { recursive: true });
  }

  // 合约映射：合约名 -> 后端文件名
  const contractMap = {
    'Token98k.sol/Token98k.json': 'token98k.json',
    'DailyVault.sol/DailyVault.json': 'daily_vault.json',
    'Nft98k.sol/Nft98k.json': 'nft98k.json',
  };

  // 获取编译时间戳作为版本号
  const version = Date.now();
  const versionInfo = {
    version: version,
    timestamp: new Date().toISOString(),
    contracts: {},
  };

  console.log('===========================================');
  console.log('📋 开始复制 ABI 文件到后端服务');
  console.log('===========================================');

  for (const [sourcePath, targetFile] of Object.entries(contractMap)) {
    const sourceFile = path.join(hardhatArtifactsDir, sourcePath);
    const targetPath = path.join(backendAbiDir, targetFile);

    if (!fs.existsSync(sourceFile)) {
      console.log(`⚠️  源文件不存在: ${sourcePath}`);
      continue;
    }

    try {
      // 读取源文件
      const artifact = JSON.parse(fs.readFileSync(sourceFile, 'utf8'));
      
      // 提取 ABI
      const abi = artifact.abi;
      if (!abi || !Array.isArray(abi)) {
        console.log(`⚠️  无效的 ABI: ${sourcePath}`);
        continue;
      }

      // 写入后端 ABI 文件（只包含 ABI 数组）
      fs.writeFileSync(targetPath, JSON.stringify(abi, null, 2), 'utf8');

      // 记录版本信息
      versionInfo.contracts[targetFile] = {
        source: sourcePath,
        abiLength: abi.length,
        contractName: artifact.contractName,
      };

      console.log(`✅ ${sourcePath} -> ${targetFile} (${abi.length} 个 ABI 项)`);
    } catch (error) {
      console.error(`❌ 复制失败 ${sourcePath}:`, error.message);
    }
  }

  // 写入版本信息文件
  const versionPath = path.join(backendAbiDir, 'version.json');
  fs.writeFileSync(versionPath, JSON.stringify(versionInfo, null, 2), 'utf8');
  console.log(`✅ 版本信息已保存: ${versionPath}`);

  console.log('===========================================');
  console.log('✅ ABI 文件复制完成！');
  console.log('===========================================');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

