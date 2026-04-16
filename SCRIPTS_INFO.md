# NPM Scripts 脚本说明

## 📋 脚本列表及说明

### 编译相关

#### `npm run compile`
**说明**: 编译所有 Solidity 合约
**命令**: `hardhat compile`
**用途**: 编译 `contracts/` 目录下的所有合约文件

---

#### `npm run copy-abi`
**说明**: 将编译后的 ABI 文件复制到后端服务目录
**命令**: `node scripts/copy_abi_to_backend.js`
**用途**: 从 `artifacts/` 目录提取 ABI 并复制到 `swap_98k/contracts/abi/` 目录
**注意**: 需要先运行 `npm run compile` 编译合约

---

#### `npm run compile-and-copy`
**说明**: 编译合约并自动复制 ABI 到后端（推荐使用）
**命令**: `hardhat compile && node scripts/copy_abi_to_backend.js`
**用途**: 一键完成编译和 ABI 复制，确保后端 ABI 与合约版本一致

---

### 部署相关

#### `npm run deploy`
**说明**: 部署所有合约（Token98k、NFT、分红池、DailyVault）
**命令**: `hardhat run scripts/1_deploy.js --network bsc`
**用途**: 部署完整的合约系统，包括：
**注意**: 部署后需要手动运行 `npm run update-backend` 更新后端配置

---

#### `npm run deploy-and-update`
**说明**: 部署所有合约并自动更新后端配置文件（推荐使用）
**命令**: `hardhat run scripts/1_deploy.js --network bsc && node scripts/update_backend_config.js`
**用途**: 一键完成部署和配置更新，包括：
- Token98k 代币合约
- Nft98k NFT 合约
- NormalNftDividendPool 普通 NFT 分红池
- NodeNftDividendPool 节点 NFT 分红池
- DailyVault 金库合约

**必需环境变量**:
- `PRIVATE_KEY` - 部署者私钥
- `BSC_MAINNET_RPC` - BSC RPC 地址
- `BSC_RPC_API_KEY` - RPC API Key
- `ROUTER_ADDRESS` - PancakeSwap Router 地址
- `USDT_ADDRESS` - USDT 代币地址

**可选环境变量**:
- `TOKEN_NAME` - Token 名称（默认：TokenKKS）
- `TOKEN_SYMBOL` - Token 符号（默认：TKS）
- `TOTAL_SUPPLY` - 总供应量（默认：1000000）
- `RECEIVE_AMOUNT` - 接收数量（默认：50000）
- `NFT_BASE_URI` - NFT 元数据基础 URI
- `WHITELIST_ADDRS` - 白名单地址（逗号分隔）
- `BACKEND_OPERATOR` - 后端操作员地址
- `MIN_BUY_BNB` - 最低购买金额

---

#### `npm run update-backend`
**说明**: 将最新部署的合约地址更新到后端服务配置文件
**命令**: `node scripts/update_backend_config.js`
**用途**: 
- 从 `deployments/bsc-56-latest.json` 读取最新部署信息
- 自动更新 `swap_98k/application.yaml` 中的合约地址
- 自动备份原配置文件

**更新的配置项**:
- `token98kAddress` - Token98k 合约地址
- `dailyVaultAddress` - DailyVault 合约地址
- `nft98kAddress` - NFT98k 合约地址
- `normalNftDividendPoolAddress` - 普通NFT分红池地址
- `nodeNftDividendPoolAddress` - 节点NFT分红池地址
- `operatorAddress` - 操作员地址

**使用示例**:
```bash
npm run update-backend
```

**输出**:
- 显示每个地址的更新情况
- 自动备份原配置文件（带时间戳）
- 显示更新后的所有合约地址

**注意**: 
- 需要先运行 `npm run deploy` 部署合约
- 如果地址未变化，会显示"地址未变化"提示

---

#### `npm run init-liquidity`
**说明**: 初始化流动性池（注入 BNB 储备并开启交易）
**命令**: `hardhat run scripts/2_init_liquidity.js --network bsc`
**用途**: 
1. 向 Token98k 合约注入 BNB 储备
2. 标记流动性已添加
3. 开启交易功能

**必需环境变量**:
- `TOKEN_ADDRESS` - Token98k 合约地址
- `LP_BNB` - 注入池子的 BNB 数量（例如：0.15）

**可选环境变量**:
- `LOCK_DAYS` - 锁定天数（默认：0）

**使用示例**:
```bash
TOKEN_ADDRESS=0x... LP_BNB=0.15 npm run init-liquidity
```

---

### 查询相关

#### `npm run check-tx`
**说明**: 检查指定交易哈希的状态和详细信息
**命令**: `hardhat run scripts/3_check_tx.js --network bsc`
**用途**: 查询交易状态、Gas 使用情况、区块号等信息

**必需环境变量**:
- `TX_HASH` - 交易哈希

**使用示例**:
```bash
TX_HASH=0x1234... npm run check-tx
```

**输出信息**:
- 交易状态（成功/失败/待打包）
- 区块号
- Gas 使用量
- Gas 价格
- 交易费用
- BSCScan 查看链接

---

#### `npm run analyze-tx`
**说明**: 分析交易详情（更详细的交易信息）
**命令**: `hardhat run scripts/analyze_tx.js --network bsc`
**用途**: 提供比 `check-tx` 更详细的交易分析信息

**必需环境变量**:
- `TX_HASH` - 交易哈希

**使用示例**:
```bash
TX_HASH=0x1234... npm run analyze-tx
```

---

### 资金管理

#### `npm run rescue-funds`
**说明**: 回收 Token98k 和 DailyVault 合约中的所有资金（BNB 和 USDT）
**命令**: `hardhat run scripts/4_rescue_all_funds.js --network bsc`
**用途**: 一次性回收两个合约中的所有资金

**必需环境变量**:
- `TOKEN_ADDRESS` - Token98k 合约地址
- `VAULT_ADDRESS` - DailyVault 合约地址

**可选环境变量**:
- `TO` - 接收地址（默认使用签名者地址）

**使用示例**:
```bash
TOKEN_ADDRESS=0x... VAULT_ADDRESS=0x... npm run rescue-funds
```

**功能**:
- 自动检查 Token98k 的 BNB 余额并回收
- 自动检查 DailyVault 的 BNB 余额并回收
- 自动检查 DailyVault 的 USDT 余额并回收
- 验证操作者是否为合约 owner

**注意**: 只有合约 owner 可以调用

---

### 推荐奖励相关

#### `npm run distribute-reward`
**说明**: 发放单个推荐奖励（链下管理）
**命令**: `hardhat run scripts/5_distribute_referral_reward.js --network bsc`
**用途**: 由后端调用，根据链下数据库的推荐关系发放推荐奖励

**必需环境变量**:
- `TOKEN_ADDRESS` - Token98k 合约地址
- `REFERRER_ADDRESS` - 推荐人地址
- `BUYER_ADDRESS` - 购买者地址
- `BUY_AMOUNT` - 购买金额（BNB，例如：0.1）

**可选环境变量**:
- `REWARD_AMOUNT` - 奖励金额（BNB，默认按购买金额的1%计算）

**使用示例**:
```bash
TOKEN_ADDRESS=0x... \
REFERRER_ADDRESS=0x推荐人地址 \
BUYER_ADDRESS=0x购买者地址 \
BUY_AMOUNT=0.1 \
npm run distribute-reward
```

**注意**: 只有合约 admin 可以调用

---

#### `npm run batch-distribute-reward`
**说明**: 批量发放推荐奖励（链下管理，减少 gas 费用）
**命令**: `hardhat run scripts/6_batch_distribute_referral.js --network bsc`
**用途**: 批量发放推荐奖励，通过一次交易处理多个奖励，节省 gas 费用

**必需环境变量**:
- `TOKEN_ADDRESS` - Token98k 合约地址
- `REFERRAL_DATA` - JSON 格式的批量数据

**REFERRAL_DATA 格式**:
```json
[
  {
    "referrer": "0x推荐人地址",
    "buyer": "0x购买者地址",
    "buyAmount": "0.1",
    "rewardAmount": "0.001"
  }
]
```

**使用示例**:
```bash
TOKEN_ADDRESS=0x... \
REFERRAL_DATA='[{"referrer":"0x...","buyer":"0x...","buyAmount":"0.1","rewardAmount":"0.001"}]' \
npm run batch-distribute-reward
```

**注意**: 
- `rewardAmount` 可选，如果不提供则按 `buyAmount` 的 1% 计算
- 只有合约 admin 可以调用

---

### 测试脚本

#### `npm run test-invest`
**说明**: 测试投资金库功能
**命令**: `hardhat run scripts/test_invest_vault.js --network bsc`
**用途**: 测试 DailyVault 的投资功能

**使用示例**:
```bash
npm run test-invest
```

---

#### `npm run test-sell`
**说明**: 测试卖出代币功能
**命令**: `hardhat run scripts/test_sell_token.js --network bsc`
**用途**: 测试 Token98k 的卖出功能

**使用示例**:
```bash
npm run test-sell
```

---

#### `npm run whitelist-example`
**说明**: 白名单配置示例脚本
**命令**: `hardhat run scripts/whitelist_example.js --network bsc`
**用途**: 演示如何配置和管理白名单

**使用示例**:
```bash
npm run whitelist-example
```

---

## 🚀 完整部署流程

### 步骤 1: 编译并复制 ABI
```bash
npm run compile-and-copy
```

### 步骤 2: 部署合约并更新后端配置（推荐）
```bash
npm run deploy-and-update
```

或者分步执行：
```bash
# 2.1 部署合约
npm run deploy

# 2.2 更新后端配置（自动从部署信息读取地址）
npm run update-backend
```

**注意**: `deploy-and-update` 会自动完成部署和配置更新，无需手动更新 `.env` 文件中的合约地址。

### 步骤 3: 初始化流动性
```bash
TOKEN_ADDRESS=0x... LP_BNB=0.15 npm run init-liquidity
```

**提示**: 如果已运行 `npm run update-backend`，可以从 `application.yaml` 中复制 `token98kAddress` 作为 `TOKEN_ADDRESS`。

### 步骤 4: 检查交易状态（可选）
```bash
TX_HASH=0x... npm run check-tx
```

---

## 📝 环境变量配置

在 `.env` 文件中配置以下变量：

```bash
# 网络配置
PRIVATE_KEY=0x你的私钥
BSC_MAINNET_RPC=https://bsc-mainnet.gateway.tatum.io/
BSC_RPC_API_KEY=t-你的API密钥

# 合约地址（部署后更新）
ROUTER_ADDRESS=0x10ED43C718714eb63d5aA57B78B54704E256024E
USDT_ADDRESS=0x55d398326f99059fF775485246999027B3197955
TOKEN_ADDRESS=
VAULT_ADDRESS=

# 部署配置
TOKEN_NAME=TokenKKS
TOKEN_SYMBOL=TKS
TOTAL_SUPPLY=1000000
RECEIVE_AMOUNT=50000
LP_BNB=0.15
```

---

## ⚠️ 注意事项

1. **网络配置**: 所有脚本默认使用 `--network bsc`，确保 `.env` 中的 RPC 配置正确
2. **权限要求**: 
   - 部署脚本需要部署者账户
   - 回收脚本需要合约 owner 权限
   - 推荐奖励脚本需要合约 admin 权限
3. **Gas 费用**: 确保账户有足够的 BNB 支付 Gas 费用
4. **合约地址**: 部署后务必保存合约地址到 `.env` 文件
5. **ABI 同步**: 每次修改合约后，运行 `npm run compile-and-copy` 更新后端 ABI

