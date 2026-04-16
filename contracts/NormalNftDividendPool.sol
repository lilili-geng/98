// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title NormalNftDividendPool
 * @dev 普通NFT分红池合约（ID: 1001-1299）
 * @notice 普通NFT持有者可以按比例领取买入税分红
 */
contract NormalNftDividendPool is Ownable {
    IERC721 public nftContract;
    uint256 public constant NORMAL_NFT_START = 1001;
    uint256 public constant NORMAL_NFT_END = 1299;

    mapping(address => uint256) public lastClaimTime;
    uint256 public minClaimInterval = 1 days;

    // 后端服务地址（可以调用批量分发）
    address public operator;

    event DividendClaimed(
        address indexed claimer,
        uint256 nftCount,
        uint256 dividend
    );
    event BatchDividendDistributed(
        uint256 totalRecipients,
        uint256 totalAmount
    );
    event MinClaimIntervalUpdated(uint256 newInterval);
    event NftContractUpdated(address indexed nftContract);
    event OperatorUpdated(address indexed operator);

    modifier onlyOperator() {
        require(
            msg.sender == operator || msg.sender == owner(),
            "Not operator"
        );
        _;
    }

    constructor(address _nftContract) Ownable(msg.sender) {
        require(_nftContract != address(0), "Invalid NFT contract");
        nftContract = IERC721(_nftContract);
    }

    function setNftContract(address _nftContract) external onlyOwner {
        require(_nftContract != address(0), "Invalid NFT contract");
        nftContract = IERC721(_nftContract);
        emit NftContractUpdated(_nftContract);
    }

    function setMinClaimInterval(uint256 _interval) external onlyOwner {
        minClaimInterval = _interval;
        emit MinClaimIntervalUpdated(_interval);
    }

    function setOperator(address _operator) external onlyOwner {
        operator = _operator;
        emit OperatorUpdated(_operator);
    }

    function getNftCount(address owner) public view returns (uint256) {
        uint256 count = 0;
        for (uint256 i = NORMAL_NFT_START; i <= NORMAL_NFT_END; i++) {
            try nftContract.ownerOf(i) returns (address nftOwner) {
                if (nftOwner == owner) {
                    count++;
                }
            } catch {}
        }
        return count;
    }

    function getTotalNfts() public view returns (uint256) {
        uint256 count = 0;
        for (uint256 i = NORMAL_NFT_START; i <= NORMAL_NFT_END; i++) {
            try nftContract.ownerOf(i) returns (address) {
                count++;
            } catch {}
        }
        return count;
    }

    function calculateDividend(address owner) public view returns (uint256) {
        uint256 nftCount = getNftCount(owner);
        if (nftCount == 0) return 0;

        uint256 totalBalance = address(this).balance;
        uint256 totalNfts = getTotalNfts();

        if (totalNfts == 0 || totalBalance == 0) return 0;

        return (totalBalance * nftCount) / totalNfts;
    }

    function claimDividend() external {
        address claimer = msg.sender;

        require(
            block.timestamp >= lastClaimTime[claimer] + minClaimInterval,
            "Too soon to claim again"
        );

        uint256 nftCount = getNftCount(claimer);
        require(nftCount > 0, "No NFT owned");

        uint256 dividend = calculateDividend(claimer);
        require(dividend > 0, "No dividend available");

        lastClaimTime[claimer] = block.timestamp;

        (bool success, ) = claimer.call{value: dividend}("");
        require(success, "Transfer failed");

        emit DividendClaimed(claimer, nftCount, dividend);
    }

    function getPoolBalance() external view returns (uint256) {
        return address(this).balance;
    }

    /**
     * @dev 获取所有NFT持有者地址列表（供后端查询使用）
     * @return holders 持有者地址数组
     * @notice 这是一个view函数，不会消耗gas，但可能返回大量数据
     */
    function getAllHolders() external view returns (address[] memory holders) {
        address[] memory tempHolders = new address[](
            NORMAL_NFT_END - NORMAL_NFT_START + 1
        );
        uint256 count = 0;

        for (uint256 i = NORMAL_NFT_START; i <= NORMAL_NFT_END; i++) {
            try nftContract.ownerOf(i) returns (address nftOwner) {
                // 检查是否已经存在（去重）
                bool exists = false;
                for (uint256 j = 0; j < count; j++) {
                    if (tempHolders[j] == nftOwner) {
                        exists = true;
                        break;
                    }
                }
                if (!exists && nftOwner != address(0)) {
                    tempHolders[count] = nftOwner;
                    count++;
                }
            } catch {}
        }

        // 创建正确大小的数组
        holders = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            holders[i] = tempHolders[i];
        }
    }

    /**
     * @dev 批量自动分发分红（供后端定时任务调用）
     * @param recipients 接收者地址数组
     * @notice 只有operator或owner可以调用
     */
    function batchDistributeDividend(
        address[] memory recipients
    ) external onlyOperator {
        require(recipients.length > 0, "Empty recipients");

        uint256 totalBalance = address(this).balance;
        require(totalBalance > 0, "No balance in pool");

        uint256 totalNfts = getTotalNfts();
        require(totalNfts > 0, "No NFTs exist");

        uint256 totalDistributed = 0;
        uint256 successCount = 0;

        for (uint256 i = 0; i < recipients.length; i++) {
            address recipient = recipients[i];
            if (recipient == address(0)) continue;

            uint256 nftCount = getNftCount(recipient);
            if (nftCount == 0) continue;

            // 计算分红（基于当前余额）
            uint256 dividend = (totalBalance * nftCount) / totalNfts;
            if (dividend == 0) continue;

            // 更新领取时间
            lastClaimTime[recipient] = block.timestamp;

            // 转账分红
            (bool success, ) = recipient.call{value: dividend}("");
            if (success) {
                totalDistributed += dividend;
                successCount++;
                emit DividendClaimed(recipient, nftCount, dividend);
            }
        }

        emit BatchDividendDistributed(successCount, totalDistributed);
    }

    /**
     * @dev 批量自动分发分红（分批处理，避免gas限制）
     * @param recipients 接收者地址数组
     * @param startIndex 开始索引
     * @param endIndex 结束索引（不包含）
     * @notice 只有operator或owner可以调用
     */
    function batchDistributeDividendBatch(
        address[] memory recipients,
        uint256 startIndex,
        uint256 endIndex
    ) external onlyOperator {
        require(endIndex > startIndex, "Invalid range");
        require(endIndex <= recipients.length, "Index out of range");

        uint256 totalBalance = address(this).balance;
        require(totalBalance > 0, "No balance in pool");

        uint256 totalNfts = getTotalNfts();
        require(totalNfts > 0, "No NFTs exist");

        uint256 totalDistributed = 0;
        uint256 successCount = 0;

        for (uint256 i = startIndex; i < endIndex; i++) {
            address recipient = recipients[i];
            if (recipient == address(0)) continue;

            uint256 nftCount = getNftCount(recipient);
            if (nftCount == 0) continue;

            uint256 dividend = (totalBalance * nftCount) / totalNfts;
            if (dividend == 0) continue;

            lastClaimTime[recipient] = block.timestamp;

            (bool success, ) = recipient.call{value: dividend}("");
            if (success) {
                totalDistributed += dividend;
                successCount++;
                emit DividendClaimed(recipient, nftCount, dividend);
            }
        }

        emit BatchDividendDistributed(successCount, totalDistributed);
    }

    function emergencyWithdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        (bool success, ) = owner().call{value: balance}("");
        require(success, "Withdraw failed");
    }

    receive() external payable {}
}
