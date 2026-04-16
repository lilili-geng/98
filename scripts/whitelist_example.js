const hre = require("hardhat");

/**
 * 白名单管理示例脚本
 * 展示如何添加白名单用户并让他们免费mint节点NFT
 */

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log("使用账户:", deployer.address);

  // 从环境变量或直接设置NFT合约地址
  const nftAddress = process.env.NFT_CONTRACT_ADDRESS;
  if (!nftAddress) {
    console.error("❌ 错误: 请设置 NFT_CONTRACT_ADDRESS 环境变量");
    process.exit(1);
  }

  const Nft = await hre.ethers.getContractFactory("Nft98k");
  const nft = Nft.attach(nftAddress);

  console.log("NFT 合约地址:", nftAddress);

  // ============ 示例1: 添加单个地址到白名单 ============
  console.log("\n=== 示例1: 添加单个地址到白名单 ===");

  const user1 = "0x1234567890123456789012345678901234567890"; // 替换为实际地址

  console.log(`添加地址 ${user1} 到白名单...`);
  // await nft.setWhitelist(user1, true);
  console.log("✅ 已添加（已注释，实际使用时取消注释）");

  // ============ 示例2: 批量添加地址到白名单 ============
  console.log("\n=== 示例2: 批量添加地址到白名单 ===");

  const users = [
    "0x1111111111111111111111111111111111111111",
    "0x2222222222222222222222222222222222222222",
    "0x3333333333333333333333333333333333333333",
  ];

  console.log(`批量添加 ${users.length} 个地址到白名单...`);
  // await nft.batchSetWhitelist(users, true);
  console.log("✅ 已添加（已注释，实际使用时取消注释）");

  // ============ 示例3: 检查地址是否在白名单中 ============
  console.log("\n=== 示例3: 检查地址是否在白名单中 ===");

  const checkAddress = user1;
  const isInWhitelist = await nft.isWhitelisted(checkAddress);
  console.log(`地址 ${checkAddress} 在白名单中:`, isInWhitelist);

  // ============ 示例4: 查看节点NFT剩余数量 ============
  console.log("\n=== 示例4: 查看节点NFT剩余数量 ===");

  const remaining = await nft.getNodeNftRemaining();
  const currentId = await nft.nodeNftCurrentId();
  console.log(`节点NFT当前ID: ${currentId}`);
  console.log(`节点NFT剩余数量: ${remaining}`);

  // ============ 示例5: 用户如何mint（需要用户自己调用）============
  console.log("\n=== 示例5: 用户mint节点NFT ===");
  console.log("用户需要调用 whitelistMintNodeNft() 函数");
  console.log("⚠️ 注意：mint成功后会自动从白名单中移除");
  console.log("\n示例调用（用户视角）：");
  console.log("await nft.whitelistMintNodeNft();");

  // ============ 示例6: 手动移除白名单地址 ============
  console.log("\n=== 示例6: 手动移除白名单地址 ===");
  console.log("如果需要手动移除某个地址（通常不需要，mint后会自动移除）：");
  // await nft.setWhitelist(user1, false);
  console.log("✅ 已移除（已注释，实际使用时取消注释）");

  console.log("\n✅ 白名单管理示例完成！");
  console.log("\n📋 重要提示：");
  console.log("1. 每个地址只能通过白名单mint一次节点NFT");
  console.log("2. 节点NFT的ID范围是 2001-2059");
  console.log("3. mint成功后会自动从白名单中移除");
  console.log("4. 用户需要自己调用 whitelistMintNodeNft() 函数来mint");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });

