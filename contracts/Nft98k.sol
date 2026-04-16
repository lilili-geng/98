// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title Nft98k
 * @dev NFT合约，用于Token98k项目的NFT分发
 * @notice 支持两种NFT类型：普通NFT (ID: 1001-1299) 和节点NFT (ID: 2001-2059)
 */
contract Nft98k is ERC721URIStorage, Ownable {
    // Token98k合约地址，只有这个地址可以铸造NFT
    address public token98kContract;

    // 元数据基础URI
    string private _baseTokenURI;

    // 普通NFT范围：1001-1200（共200个）
    uint256 public constant NORMAL_NFT_START_ID = 1001;
    uint256 public constant NORMAL_NFT_END_ID = 1200;

    // 白名单管理（单一白名单）
    mapping(address => bool) public whitelist;

    // 节点NFT的当前ID（从2001开始）
    uint256 public nodeNftCurrentId = 2001;

    // 节点NFT的最大ID（2059）
    uint256 public constant NODE_NFT_MAX_ID = 2059;

    // 节点NFT的起始ID
    uint256 public constant NODE_NFT_START_ID = 2001;

    // 事件
    event Token98kContractUpdated(address indexed newContract);
    event BaseURIUpdated(string newBaseURI);
    event WhitelistUpdated(address indexed account, bool enabled);
    event WhitelistBatchUpdated(address[] accounts, bool enabled);
    event WhitelistNodeNftMinted(address indexed to, uint256 indexed tokenId);

    /**
     * @dev 构造函数
     * @param name NFT名称
     * @param symbol NFT符号
     * @param baseTokenURI 元数据基础URI（网关形式，例如：https://xxx.mypinata.cloud/ipfs/<cid>/）
     */
    constructor(
        string memory name,
        string memory symbol,
        string memory baseTokenURI
    ) ERC721(name, symbol) Ownable(msg.sender) {
        _baseTokenURI = baseTokenURI;
    }

    /**
     * @dev 设置Token98k合约地址，只有owner可以调用
     * @param _token98kContract Token98k合约地址
     */
    function setToken98kContract(address _token98kContract) external onlyOwner {
        require(_token98kContract != address(0), "Invalid address");
        token98kContract = _token98kContract;
        emit Token98kContractUpdated(_token98kContract);
    }

    /**
     * @dev 设置基础URI，只有owner可以调用
     * @param baseURI 新的基础URI
     */
    function setBaseURI(string memory baseURI) external onlyOwner {
        _baseTokenURI = baseURI;
        emit BaseURIUpdated(baseURI);
    }

    /**
     * @dev 返回基础URI
     */
    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }

    /**
     * @dev 将uint256转换为string（辅助函数）
     */
    function _uintToString(uint256 value) private pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }

    /**
     * @dev 返回标准化的元数据路径：<baseURI><tokenId>.json
     */
    function _defaultTokenURI(
        uint256 tokenId
    ) internal view returns (string memory) {
        return
            string(
                abi.encodePacked(_baseTokenURI, _uintToString(tokenId), ".json")
            );
    }

    /**
     * @dev 铸造NFT，只能由Token98k合约调用
     * @param to NFT接收者地址
     * @param tokenId NFT的token ID
     * @param uri NFT的元数据URI（相对于baseURI的路径）
     */
    function safeMint(address to, uint256 tokenId, string memory uri) external {
        // 只有Token98k合约可以调用
        require(
            msg.sender == token98kContract,
            "Only Token98k contract can mint"
        );
        require(to != address(0), "Cannot mint to zero address");
        require(!exists(tokenId), "Token already minted");
        // 普通NFT限定在 1001-1200；节点NFT仍走 2001-2059
        require(
            (tokenId >= NORMAL_NFT_START_ID && tokenId <= NORMAL_NFT_END_ID) ||
                (tokenId >= NODE_NFT_START_ID && tokenId <= NODE_NFT_MAX_ID),
            "Invalid tokenId"
        );

        // 铸造NFT
        _safeMint(to, tokenId);

        // 设置token URI：
        // - 传入 uri 为空时，自动使用 <baseURI><tokenId>.json（网关形式）
        // - 传入 uri 非空时，保持兼容（按历史逻辑保存）
        if (bytes(uri).length == 0) {
            _setTokenURI(tokenId, _defaultTokenURI(tokenId));
        } else {
            _setTokenURI(tokenId, uri);
        }
    }

    /**
     * @dev 批量铸造NFT（可选功能，用于管理员手动分发）
     * @param to NFT接收者地址
     * @param tokenIds NFT的token ID数组
     * @param uris NFT的元数据URI数组
     */
    function batchMint(
        address to,
        uint256[] memory tokenIds,
        string[] memory uris
    ) external onlyOwner {
        require(tokenIds.length == uris.length, "Arrays length mismatch");
        require(to != address(0), "Cannot mint to zero address");

        for (uint256 i = 0; i < tokenIds.length; i++) {
            require(!exists(tokenIds[i]), "Token already minted");
            _safeMint(to, tokenIds[i]);
            _setTokenURI(tokenIds[i], uris[i]);
        }
    }

    /**
     * @dev 检查token是否存在
     * @param tokenId 要检查的token ID
     * @return 是否存在
     */
    function exists(uint256 tokenId) public view returns (bool) {
        try this.ownerOf(tokenId) returns (address) {
            return true;
        } catch {
            return false;
        }
    }

    /**
     * @dev 获取token的完整URI
     * @param tokenId token ID
     * @return 完整的URI
     */
    function tokenURI(
        uint256 tokenId
    ) public view override returns (string memory) {
        return super.tokenURI(tokenId);
    }

    // ============ 白名单管理功能 ============

    /**
     * @dev 添加/移除单个地址到白名单
     * @param account 要添加/移除的地址
     * @param enabled true=添加到白名单, false=从白名单移除
     */
    function setWhitelist(address account, bool enabled) external onlyOwner {
        require(account != address(0), "Invalid address");
        whitelist[account] = enabled;
        emit WhitelistUpdated(account, enabled);
    }

    /**
     * @dev 批量添加/移除地址到白名单
     * @param accounts 要添加/移除的地址数组
     * @param enabled true=添加到白名单, false=从白名单移除
     */
    function batchSetWhitelist(
        address[] memory accounts,
        bool enabled
    ) external onlyOwner {
        require(accounts.length > 0, "Empty array");
        for (uint256 i = 0; i < accounts.length; i++) {
            require(accounts[i] != address(0), "Invalid address");
            whitelist[accounts[i]] = enabled;
        }
        emit WhitelistBatchUpdated(accounts, enabled);
    }

    /**
     * @dev 检查地址是否在白名单中
     * @param account 要检查的地址
     * @return 是否在白名单中
     */
    function isWhitelisted(address account) public view returns (bool) {
        return whitelist[account];
    }

    /**
     * @dev 白名单用户免费mint节点NFT
     * @notice 每个地址只能mint一次，mint的是节点NFT（ID: 2001-2059）
     * @notice mint成功后会自动从白名单中移除
     */
    function whitelistMintNodeNft() external {
        address to = msg.sender;

        // 检查是否在白名单中
        require(whitelist[to], "Not in whitelist");

        // 检查节点NFT是否还有剩余
        require(
            nodeNftCurrentId <= NODE_NFT_MAX_ID,
            "No more node NFTs available"
        );

        // 检查token ID是否已被使用
        require(!exists(nodeNftCurrentId), "Token ID already exists");

        uint256 tokenId = nodeNftCurrentId;
        string memory uri = _defaultTokenURI(tokenId);

        // 从白名单中移除（mint后自动移除）
        whitelist[to] = false;

        // 递增ID
        nodeNftCurrentId++;

        // 铸造NFT
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, uri);

        emit WhitelistNodeNftMinted(to, tokenId);
    }

    /**
     * @dev 设置节点NFT的当前ID（仅owner，用于特殊情况）
     * @param newCurrentId 新的当前ID
     */
    function setNodeNftCurrentId(uint256 newCurrentId) external onlyOwner {
        require(
            newCurrentId >= NODE_NFT_START_ID &&
                newCurrentId <= NODE_NFT_MAX_ID,
            "Invalid ID range"
        );
        nodeNftCurrentId = newCurrentId;
    }

    /**
     * @dev 获取节点NFT的剩余数量
     * @return 剩余数量
     */
    function getNodeNftRemaining() public view returns (uint256) {
        if (nodeNftCurrentId > NODE_NFT_MAX_ID) {
            return 0;
        }
        return NODE_NFT_MAX_ID - nodeNftCurrentId + 1;
    }

    // _uintToString moved above (used by _defaultTokenURI)
}
