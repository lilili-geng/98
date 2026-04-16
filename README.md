# Sample Hardhat Project

This project demonstrates a basic Hardhat use case. It comes with a sample contract, a test for that contract, and a Hardhat Ignition module that deploys that contract.

Try running some of the following tasks:

```shell
npx hardhat help
npx hardhat test
REPORT_GAS=true npx hardhat test
npx hardhat node
npx hardhat ignition deploy ./ignition/modules/Lock.js
```


# 脚本整理总结

## ✅ 已完成的整理工作

### 1. .env 文件更新
- ✅ 重新组织，按功能分类
- ✅ 添加清晰的注释和分隔符
- ✅ 保留所有有用的配置项
- ✅ 添加了新的合约地址字段（NFT_ADDRESS, NORMAL_POOL_ADDRESS, NODE_POOL_ADDRESS）

### 2. 脚本清理
已删除以下旧脚本（已被新脚本替代）：
- ❌ `deploy.js` → 已被 `1_deploy.js` 替代
- ❌ `init_lp_and_start.js` → 已被 `2_init_liquidity.js` 替代
- ❌ `rescue_pool_bnb.js` → 已被 `4_rescue_all_funds.js` 整合
- ❌ `rescue_pool_bnb_direct.js` → 已被 `4_rescue_all_funds.js` 整合
- ❌ `rescue_vault_funds.js` → 已被 `4_rescue_all_funds.js` 整合
- ❌ `rescue_vault_funds_direct.js` → 已被 `4_rescue_all_funds.js` 整合

## 📁 当前脚本列表

### 主要脚本（按使用顺序）
1. **`1_deploy.js`** - 部署所有合约
2. **`2_init_liquidity.js`** - 初始化流动性池
3. **`3_check_tx.js`** - 检查交易状态
4. **`4_rescue_all_funds.js`** - 回收所有合约资金

### 工具脚本
- **`save_deployment.js`** - 部署信息保存工具（被新脚本使用）

### 测试/调试脚本（可选保留）
- **`analyze_tx.js`** - 交易分析工具
- **`test_invest_vault.js`** - 测试投资功能
- **`test_sell_token.js`** - 测试卖出功能
- **`whitelist_example.js`** - 白名单设置示例

## 📝 .env 文件结构

```
# 网络配置
- PRIVATE_KEY
- BSC_MAINNET_RPC
- BSC_RPC_API_KEY
- BSC_TESTNET_RPC

# 合约地址配置
- ROUTER_ADDRESS
- USDT_ADDRESS
- TOKEN_ADDRESS
- VAULT_ADDRESS
- NFT_ADDRESS
- NORMAL_POOL_ADDRESS
- NODE_POOL_ADDRESS

# 部署配置
- TOKEN_NAME, TOKEN_SYMBOL, etc.
- NFT_BASE_URI
- WHITELIST_ADDRS
- BACKEND_OPERATOR

# 初始化流动性配置
- LP_BNB
- LOCK_DAYS

# 测试/调试配置
- SELL_AMOUNT_TOKEN
- TX_HASH
```

## 🚀 快速开始

1. **部署合约**
   ```bash
   npx hardhat run scripts/1_deploy.js --network bsc
   ```

2. **初始化流动性**
   ```bash
   TOKEN_ADDRESS=0x... LP_BNB=0.15 npx hardhat run scripts/2_init_liquidity.js --network bsc
   ```

3. **检查交易**
   ```bash
   TX_HASH=0x... npx hardhat run scripts/3_check_tx.js --network bsc
   ```

4. **回收资金**
   ```bash
   TOKEN_ADDRESS=0x... VAULT_ADDRESS=0x... npx hardhat run scripts/4_rescue_all_funds.js
   ```

