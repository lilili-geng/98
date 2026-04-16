const fs = require("fs");
const path = require("path");

/**
 * 保存部署信息到 JSON 文件
 * @param {Object} deploymentInfo - 部署信息对象
 * @param {string} networkName - 网络名称（如 "bsc", "bsc_testnet"）
 */
function saveDeploymentInfo(deploymentInfo, networkName = "bsc") {
  const deploymentDir = path.join(__dirname, "..", "deployments");
  
  // 确保部署目录存在
  if (!fs.existsSync(deploymentDir)) {
    fs.mkdirSync(deploymentDir, { recursive: true });
  }

  // 构建文件名，包含网络名称和时间戳
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").split("T")[0];
  const filename = `${networkName}-${timestamp}.json`;
  const filepath = path.join(deploymentDir, filename);

  // 读取现有文件（如果存在）
  let existingData = {};
  if (fs.existsSync(filepath)) {
    try {
      const fileContent = fs.readFileSync(filepath, "utf8");
      existingData = JSON.parse(fileContent);
    } catch (err) {
      console.warn(`⚠️  无法读取现有部署文件: ${err.message}`);
    }
  }

  // 合并数据（新数据优先）
  const deploymentData = {
    ...existingData,
    ...deploymentInfo,
    updatedAt: new Date().toISOString(),
  };

  // 写入文件
  try {
    fs.writeFileSync(filepath, JSON.stringify(deploymentData, null, 2), "utf8");
    console.log(`✅ 部署信息已保存到: ${filepath}`);
    return filepath;
  } catch (err) {
    console.error(`❌ 保存部署信息失败: ${err.message}`);
    throw err;
  }
}

/**
 * 保存最新部署信息到 latest.json（便于快速查看）
 */
function saveLatestDeployment(deploymentInfo, networkName = "bsc") {
  const deploymentDir = path.join(__dirname, "..", "deployments");
  
  if (!fs.existsSync(deploymentDir)) {
    fs.mkdirSync(deploymentDir, { recursive: true });
  }

  const latestFile = path.join(deploymentDir, `${networkName}-latest.json`);
  const latestData = {
    ...deploymentInfo,
    updatedAt: new Date().toISOString(),
  };

  try {
    fs.writeFileSync(latestFile, JSON.stringify(latestData, null, 2), "utf8");
    console.log(`✅ 最新部署信息已保存到: ${latestFile}`);
    return latestFile;
  } catch (err) {
    console.error(`❌ 保存最新部署信息失败: ${err.message}`);
    throw err;
  }
}

module.exports = {
  saveDeploymentInfo,
  saveLatestDeployment,
};

