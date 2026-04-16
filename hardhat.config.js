require("@nomiclabs/hardhat-ethers");
require("dotenv").config();

const { PRIVATE_KEY, BSC_MAINNET_RPC, BSC_RPC_API_KEY } = process.env;

// 构建网络配置
const bscNetworkConfig = {
  url: BSC_MAINNET_RPC || "https://bsc-dataseed1.binance.org",
  accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
  chainId: 56,
  gasPrice: 5_000_000_000,
  timeout: 120000, // 增加超时时间
  verify: {
    enabled: false
  }
};

// Hardhat 2.x 支持 httpHeaders 选项来添加自定义 HTTP headers
if (BSC_RPC_API_KEY) {
  bscNetworkConfig.httpHeaders = {
    "x-api-key": BSC_RPC_API_KEY,
    "accept": "application/json",
    "content-type": "application/json"
  };
}

module.exports = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200
      },
      viaIR: true
    }
  },
  networks: {
    bsc: bscNetworkConfig
  }
};
