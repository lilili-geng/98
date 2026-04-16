const hre = require("hardhat");
const { ethers } = require("hardhat");
const axios = require("axios");

// 带重试的 RPC 调用
async function retryRpcCall(fn, maxRetries = 3, retryDelay = 2000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await Promise.race([
        fn(),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error("RPC请求超时（30秒）")), 30000);
        })
      ]);
    } catch (error) {
      if (i === maxRetries - 1) {
        throw error;
      }
      // 如果是超时或网络错误，重试
      if (error.message.includes("超时") || error.message.includes("timeout") || error.code === "ECONNRESET") {
        await new Promise(resolve => setTimeout(resolve, retryDelay));
        continue;
      }
      throw error;
    }
  }
}

async function waitTx(tx, label, provider) {
  process.stdout.write(`${label}... `);

  // 获取交易哈希
  const txHash = tx.hash || tx.transactionHash;
  if (!txHash) {
    throw new Error("无法获取交易哈希");
  }

  console.log(`\n   交易哈希: ${txHash}`);
  console.log(`   浏览器查看: https://bscscan.com/tx/${txHash}`);
  process.stdout.write(`   等待确认`);

  const startTime = Date.now();
  const maxAttempts = 120; // 最多尝试 120 次（6分钟）
  const pollInterval = 3000; // 每 3 秒轮询一次
  let consecutiveErrors = 0; // 连续错误计数

  // 直接使用手动轮询，不依赖 tx.wait()
  for (let i = 0; i < maxAttempts; i++) {
    await new Promise(resolve => setTimeout(resolve, pollInterval));

    try {
      // 使用重试机制调用 RPC
      const receipt = await retryRpcCall(
        () => provider.getTransactionReceipt(txHash),
        3, // 最多重试 3 次
        2000 // 重试延迟 2 秒
      );

      if (receipt) {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        if (receipt.status === 1) {
          console.log(` ✅ 确认成功 (耗时: ${elapsed}秒, 区块: ${receipt.blockNumber})`);
          return receipt;
        } else {
          throw new Error(`交易失败 (区块: ${receipt.blockNumber})`);
        }
      }
      consecutiveErrors = 0; // 重置错误计数
    } catch (pollError) {
      consecutiveErrors++;

      // 如果是交易失败错误，直接抛出
      if (pollError.message && pollError.message.includes("交易失败")) {
        throw pollError;
      }

      // 如果连续错误太多，可能是 RPC 问题
      if (consecutiveErrors >= 5) {
        console.log(`\n   ⚠️  RPC 响应异常，已连续失败 ${consecutiveErrors} 次`);
        console.log(`   错误: ${pollError.message}`);
        console.log(`   建议检查 RPC 节点状态或网络连接`);
        console.log(`   交易哈希: ${txHash}`);
        console.log(`   可以稍后手动检查交易状态`);
      }

      // 继续轮询
    }

    // 每 10 次显示一个点
    if (i % 10 === 9) {
      process.stdout.write(".");
    }

    // 每 20 次显示一次进度
    if (i > 0 && i % 20 === 19) {
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
      process.stdout.write(` (${elapsed}秒)`);
    }
  }

  throw new Error(`等待交易确认超时 (${maxAttempts * pollInterval / 1000}秒)，请手动检查交易: ${txHash}`);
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

  // 创建自定义的 fetchJson 函数，使用 axios 支持自定义 headers
  // ethers.js 的 fetchJson 签名是: fetchJson(url, json)
  const customFetchJson = async (url, json) => {
    const headers = {
      "accept": "application/json",
      "content-type": "application/json",
      ...(BSC_RPC_API_KEY ? { "x-api-key": BSC_RPC_API_KEY } : {})
    };

    try {
      // 调试：如果是 eth_blockNumber 请求，打印日志
      if (json && json.method === "eth_blockNumber") {
        console.log(`   [调试] 请求 RPC: ${json.method}`);
      }

      const response = await axios.post(url, json, {
        headers,
        timeout: 60000 // 60秒超时（Tatum 节点可能响应较慢）
      });

      // 确保返回正确的格式
      if (response.data && typeof response.data === 'object') {
        return response.data;
      }

      return response.data;
    } catch (error) {
      if (error.response) {
        // axios 错误响应
        const errorData = error.response.data;
        // ethers.js 期望的错误格式
        if (errorData && errorData.error) {
          const rpcError = {
            code: errorData.error.code || -32000,
            message: errorData.error.message || JSON.stringify(errorData.error),
            data: errorData.error.data
          };
          throw rpcError;
        }
        // 如果没有 error 字段，创建一个
        const rpcError = {
          code: -32000,
          message: JSON.stringify(errorData)
        };
        throw rpcError;
      }

      // 网络错误或超时
      if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
        throw {
          code: -32000,
          message: 'Request timeout'
        };
      }

      throw error;
    }
  };

  // 创建 connection 对象，使用自定义的 fetchJson
  const connection = {
    url: BSC_MAINNET_RPC,
    fetchJson: customFetchJson
  };

  // 创建 network 对象，禁用 ENS
  const network = {
    chainId: 56,
    name: "bsc",
    ensAddress: null // 禁用 ENS
  };

  // 使用 JsonRpcProvider，传递自定义 connection 和 network
  const provider = new ethers.providers.JsonRpcProvider(connection, network);

  // 设置轮询间隔（BSC 出块时间约 3 秒）
  provider.pollingInterval = 3000; // 3 秒

  // 测试 provider 是否正常工作（带重试）
  console.log("正在测试 RPC 连接...");
  let blockNumber = null;
  for (let retry = 0; retry < 3; retry++) {
    try {
      blockNumber = await Promise.race([
        provider.getBlockNumber(),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error("RPC连接超时（30秒）")), 30000);
        })
      ]);
      console.log(`✅ RPC 连接正常，当前区块高度: ${blockNumber}`);
      break;
    } catch (error) {
      if (retry === 2) {
        console.error(`❌ RPC 连接测试失败（已重试3次）: ${error.message}`);
        console.error(`   请检查 RPC 节点是否可用: ${BSC_MAINNET_RPC}`);
        console.error(`   如果使用 Tatum，请确认 API Key 是否正确且有足够额度`);
        console.error(`   建议：可以尝试使用 Binance 公共节点: https://bsc-dataseed1.binance.org`);
        throw error;
      }
      console.log(`   ⚠️  RPC 连接测试失败，2秒后重试... (${retry + 1}/3)`);
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  // 重写 resolveName 方法，确保不会尝试 ENS 解析
  provider.resolveName = async (name) => {
    if (ethers.utils.isAddress(name)) {
      return name;
    }
    throw new Error(`ENS resolution not supported on BSC network. Use address instead of: ${name}`);
  };

  // 创建 signer
  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  const signerAddress = await signer.getAddress();

  console.log("============================================");
  console.log("💧 初始化流动性池");
  console.log("============================================");
  console.log("操作账户:", signerAddress);
  console.log("");

  // 获取并清理 tokenAddress（移除可能的注释）
  let tokenAddress = mustEnv("TOKEN_ADDRESS");
  // 移除注释部分（如果有）
  tokenAddress = tokenAddress.split("//")[0].trim();
  // 验证地址格式
  if (!ethers.utils.isAddress(tokenAddress)) {
    throw new Error(`Invalid TOKEN_ADDRESS: ${tokenAddress}`);
  }

  const lpBnb = mustEnv("LP_BNB");
  const lockDays = parseInt(process.env.LOCK_DAYS || "0", 10);

  if (Number.isNaN(lockDays) || lockDays < 0 || lockDays > 36500) {
    throw new Error(`Invalid LOCK_DAYS=${process.env.LOCK_DAYS}`);
  }

  console.log("Token地址:", tokenAddress);
  console.log("注入BNB数量:", lpBnb);
  console.log("锁定天数:", lockDays);
  console.log("");

  // 获取合约 ABI
  const Token98kArtifact = await hre.artifacts.readArtifact("Token98k");
  const token = new ethers.Contract(tokenAddress, Token98kArtifact.abi, signer);

  // 检查合约状态（添加超时和调试信息）
  console.log("正在检查合约状态...");
  try {
    const liquidityAddedPromise = token.liquidityAdded();
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error("检查合约状态超时（30秒）"));
      }, 30000); // 30秒超时
    });

    const liquidityAdded = await Promise.race([liquidityAddedPromise, timeoutPromise]);

    if (liquidityAdded) {
      console.log("⚠️  流动性已添加，跳过初始化");
      return;
    }
    console.log("✅ 合约状态检查完成，可以继续初始化");
  } catch (error) {
    console.error(`❌ 检查合约状态失败: ${error.message}`);
    console.error("   这可能是网络问题，但您可以尝试继续执行");
    console.error("   如果合约已经初始化，后续操作会失败");
    console.log("");
    // 不抛出错误，继续执行
  }

  // 检查账户余额
  const balance = await provider.getBalance(signerAddress);
  const balanceEth = ethers.utils.formatEther(balance);
  const requiredEth = parseFloat(lpBnb) + 0.01; // 注入金额 + gas 费用（约0.01 BNB）
  console.log(`账户余额: ${balanceEth} BNB`);
  if (parseFloat(balanceEth) < requiredEth) {
    throw new Error(`余额不足！需要至少 ${requiredEth} BNB，当前余额: ${balanceEth} BNB`);
  }
  console.log("");

  // 1. 注入 BNB 储备
  console.log("正在注入 BNB 储备...");
  try {
    const tx1 = await token.addLiquidityEth({ value: ethers.utils.parseEther(lpBnb) });
    await waitTx(tx1, "addLiquidityEth", provider);
  } catch (error) {
    console.error(`\n❌ 注入 BNB 储备失败: ${error.message}`);
    throw error;
  }

  // 2. 标记流动性已添加
  console.log("正在标记流动性已添加...");
  try {
    const tx2 = await token.initLiquidity(lockDays);
    await waitTx(tx2, "initLiquidity", provider);
  } catch (error) {
    console.error(`\n❌ 标记流动性已添加失败: ${error.message}`);
    throw error;
  }

  // 3. 开启交易
  console.log("正在开启交易...");
  try {
    const tx3 = await token.startTrade();
    await waitTx(tx3, "startTrade", provider);
  } catch (error) {
    console.error(`\n❌ 开启交易失败: ${error.message}`);
    throw error;
  }

  console.log("");
  console.log("============================================");
  console.log("✅ 流动性池初始化完成！");
  console.log("============================================");
}

main().catch((e) => {
  console.error("❌ 初始化失败:", e);
  process.exitCode = 1;
});

