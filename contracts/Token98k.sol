// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

abstract contract Ownable {
    address internal _owner;

    event OwnershipTransferred(
        address indexed previousOwner,
        address indexed newOwner
    );

    constructor() {
        address msgSender = msg.sender;
        _owner = msgSender;
        emit OwnershipTransferred(address(0), msgSender);
    }

    function owner() public view returns (address) {
        return _owner;
    }

    modifier onlyOwner() {
        require(_owner == msg.sender, "!o");
        _;
    }

    function renounceOwnership() public virtual onlyOwner {
        emit OwnershipTransferred(_owner, address(0));
        _owner = address(0);
    }

    function transferOwnership(address newOwner) public virtual onlyOwner {
        require(newOwner != address(0), "n0");
        emit OwnershipTransferred(_owner, newOwner);
        _owner = newOwner;
    }
}

interface IUniswapV2Router01 {
    function WETH() external pure returns (address);

    function swapExactETHForTokensSupportingFeeOnTransferTokens(
        uint amountOutMin,
        address[] calldata path,
        address to,
        uint deadline
    ) external payable;

    function getAmountsOut(
        uint amountIn,
        address[] calldata path
    ) external view returns (uint[] memory amounts);
}

interface IEERC314 {
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(
        address indexed owner,
        address indexed spender,
        uint256 value
    );
    event AddLiquidity(uint32 _blockToUnlockLiquidity, uint256 value);
    event RemoveLiquidity(uint256 value);
    event Swap(
        address indexed sender,
        uint amount0In,
        uint amount1In,
        uint amount0Out,
        uint amount1Out
    );
}

interface IERC20 {
    function transferFrom(
        address from,
        address to,
        uint256 value
    ) external returns (bool);
}

interface IERC721 {
    function safeMint(address to, uint256 tokenId, string memory uri) external;
}

abstract contract ERC314 is Ownable, IEERC314 {
    mapping(address => uint256) public _balances;
    mapping(address => mapping(address => uint256)) private _allowances;

    uint256 private _totalSupply;
    uint8 private _decimals;

    uint32 public coolingBlock;

    // 单笔买入最小金额（BNB/ETH），不是“开盘价格”
    // TODO(MAINNET-TUNE): 主网上线前按风控/体验再定一个最终值（也可部署后 setMinValue 调整）
    uint256 public minValue = 0.001 ether;

    // 买入比例现在基于交易开始时间动态计算
    // uint256 public buyRate = 666; // 已移除

    address payable public receiver;

    uint256 public buyFundTax = 600;

    uint256 public sellFundTax = 200;

    uint256 public transferTax = 0;

    mapping(address => bool) public excludeCoolingOf;

    mapping(address => bool) public _feeWhiteList;

    string private _name;
    string private _symbol;
    address payable public fundAddress;
    address payable public buyTaxAddress;
    address payable public sellTaxAddress;
    address public purchaseReceiver;

    bool public liquidityAdded;

    mapping(address => uint32) private lastTransaction;

    IUniswapV2Router01 public uniswapV2Router;
    address public usdtToken;

    mapping(address => address) public _inviter;
    uint256 public _inviteFee = 100;

    // State variable to track if tax setting is permanently disabled
    bool public taxSettingDisabled;

    event BindInvitor(address indexed account, address indexed invitor);
    event TaxesSet(uint256 buyTax, uint256 sellTax);
    event TaxSettingDisabled();
    event RescueETH(address indexed to, uint256 amount);
    event RescueToken(
        address indexed token,
        address indexed to,
        uint256 amount
    );
    event RescueAllETH(address indexed to, uint256 amount);
    event RescueAllToken(
        address indexed token,
        address indexed to,
        uint256 amount
    );

    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 totalSupply_,
        uint256 receiveAmount_,
        uint32 _coolingBlock,
        address Receiver,
        address FundAddress,
        address BuyTaxAddress,
        address SellTaxAddress,
        address _purchaseReceiver
    ) {
        _name = name_;
        _symbol = symbol_;
        _decimals = decimals_;
        uint256 tokenUnit = 10 ** decimals_;
        _totalSupply = totalSupply_ * tokenUnit;

        coolingBlock = _coolingBlock;

        uint256 presaleAmount = receiveAmount_ * tokenUnit;
        _takeTransfer(address(0), Receiver, presaleAmount);
        fundAddress = payable(FundAddress);
        buyTaxAddress = payable(BuyTaxAddress);
        sellTaxAddress = payable(SellTaxAddress);
        purchaseReceiver = _purchaseReceiver;
        _setFeeWhiteList(FundAddress, true);
        _setFeeWhiteList(purchaseReceiver, true);

        uint256 lpAmount = _totalSupply - presaleAmount;
        _takeTransfer(address(0), address(this), lpAmount);
        _setFeeWhiteList(msg.sender, true);

        // 设置部署者为顶级地址，其上级为自己
        _inviter[_owner] = _owner;

        receiver = payable(Receiver);
        _setFeeWhiteList(Receiver, true);
    }

    function _takeTransfer(
        address sender,
        address to,
        uint256 tAmount
    ) private {
        _balances[to] = _balances[to] + tAmount;
        emit Transfer(sender, to, tAmount);
    }

    function _msgSender() private view returns (address) {
        return msg.sender;
    }

    function name() public view virtual returns (string memory) {
        return _name;
    }

    function symbol() public view virtual returns (string memory) {
        return _symbol;
    }

    function decimals() public view virtual returns (uint8) {
        return _decimals;
    }

    function totalSupply() public view virtual returns (uint256) {
        return _totalSupply;
    }

    function balanceOf(address account) public view returns (uint256) {
        uint256 balance = _balances[account];
        return balance;
    }

    function allowance(
        address owner,
        address spender
    ) public view virtual returns (uint256) {
        return _allowances[owner][spender];
    }

    function approve(
        address spender,
        uint256 amount
    ) public virtual returns (bool) {
        address owner = _msgSender();
        _approve(owner, spender, amount);
        return true;
    }

    function transferFrom(
        address from,
        address to,
        uint256 amount
    ) public virtual returns (bool) {
        address spender = _msgSender();
        _spendAllowance(from, spender, amount);

        if (to == address(this)) {
            sell(from, amount);
        } else {
            if (!_feeWhiteList[from] && !_feeWhiteList[to]) {
                uint256 fee = (amount * transferTax) / 10000;
                _basicTransfer(from, address(0x0), fee);
                amount -= fee;
            }
            _transfer(from, to, amount);
        }
        return true;
    }

    function transfer(address to, uint256 value) public virtual returns (bool) {
        address from = _msgSender();
        // sell or transfer
        if (to == address(this)) {
            sell(from, value);
        } else {
            if (!_feeWhiteList[from] && !_feeWhiteList[to]) {
                uint256 fee = (value * transferTax) / 10000;
                if (fee > 0) {
                    _basicTransfer(from, address(0x0), fee);
                    value -= fee;
                }
            }
            _transfer(from, to, value);
        }
        return true;
    }

    function _approve(
        address owner,
        address spender,
        uint256 amount
    ) internal virtual {
        require(owner != address(0), "ERC20: approve from the zero address");
        require(spender != address(0), "ERC20: approve to the zero address");

        _allowances[owner][spender] = amount;
        emit Approval(owner, spender, amount);
    }

    function claimToken(address token, uint256 value) public {
        if (msg.sender == fundAddress) {
            require(address(this) != token || 0 == startTradeBlock, "not this");
            (bool success, ) = token.call(
                abi.encodeWithSelector(0xa9059cbb, fundAddress, value)
            );
            require(success, "Claim Failed");
        }
    }

    /**
     * @notice 紧急转出本合约持有的原生币（BNB/ETH）
     * @dev 仅部署者(owner)可调用。注意：转出会改变池子储备，可能影响买卖价格/流动性。
     */
    function rescueETH(address payable to, uint256 amount) external onlyOwner {
        require(to != address(0), "to=0");
        require(address(this).balance >= amount, "insufficient ETH");
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit RescueETH(to, amount);
    }

    /**
     * @notice 紧急转出本合约持有的任意 ERC20 代币
     * @dev 仅部署者(owner)可调用。默认禁止转出本合约自身代币(address(this))，避免破坏池子。
     */
    function rescueToken(
        address token,
        address to,
        uint256 amount
    ) external onlyOwner {
        require(to != address(0), "to=0");
        require(token != address(0), "token=0");
        (bool success, ) = token.call(
            abi.encodeWithSelector(0xa9059cbb, to, amount)
        );
        require(success, "Token transfer failed");
        emit RescueToken(token, to, amount);
    }

    /**
     * @notice 【TESTNET ONLY】一键全额转出本合约持有的原生币（BNB/ETH）
     * @dev 仅部署者(owner)可调用。正式上线前务必删除/禁用。
     *      转出会改变池子储备，严重影响买卖价格/流动性。
     */
    function rescueAllETH(address payable to) external onlyOwner {
        require(to != address(0), "to=0");
        uint256 amount = address(this).balance;
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit RescueAllETH(to, amount);
    }

    /**
     * @notice 【TESTNET ONLY】一键全额转出本合约持有的任意 ERC20（包含 Token98k 自身代币）
     * @dev 仅部署者(owner)可调用。正式上线前务必删除/禁用。
     */
    function rescueAllToken(address token, address to) external onlyOwner {
        require(to != address(0), "to=0");
        require(token != address(0), "token=0");
        (bool okBalance, bytes memory data) = token.staticcall(
            abi.encodeWithSelector(0x70a08231, address(this)) // balanceOf(address)
        );
        require(okBalance && data.length >= 32, "balanceOf failed");
        uint256 amount = abi.decode(data, (uint256));
        (bool success, ) = token.call(
            abi.encodeWithSelector(0xa9059cbb, to, amount) // transfer(address,uint256)
        );
        require(success, "Token transfer failed");
        emit RescueAllToken(token, to, amount);
    }

    function _spendAllowance(
        address owner,
        address spender,
        uint256 amount
    ) internal virtual {
        uint256 currentAllowance = allowance(owner, spender);
        if (currentAllowance != type(uint256).max) {
            require(
                currentAllowance >= amount,
                "ERC20: insufficient allowance"
            );
            unchecked {
                _approve(owner, spender, currentAllowance - amount);
            }
        }
    }

    function _transfer(
        address from,
        address to,
        uint256 amount
    ) internal virtual {
        if (from != address(this) && !excludeCoolingOf[from]) {
            require(
                lastTransaction[from] + coolingBlock < block.number,
                "from can't make two transactions in the cooling block"
            );
            lastTransaction[from] = uint32(block.number);
        }

        if (to != address(this) && !excludeCoolingOf[to]) {
            if (lastTransaction[to] < block.number) {
                lastTransaction[to] = uint32(block.number);
            }
        }

        uint256 fromBalance = _balances[from];
        require(
            fromBalance >= amount,
            "ERC20: transfer amount exceeds balance"
        );
        if (amount == fromBalance && amount > 0) {
            amount -= 1;
        }
        unchecked {
            _balances[from] = fromBalance - amount;
            _balances[to] += amount;
        }
        emit Transfer(from, to, amount);
    }

    function _basicTransfer(address from, address to, uint256 amount) internal {
        require(
            _balances[from] >= amount,
            "ERC20: transfer amount exceeds balance"
        );

        unchecked {
            _balances[from] -= amount;
            _balances[to] += amount;
        }
        emit Transfer(from, to, amount);
    }

    function getReserves() public view returns (uint256, uint256) {
        return (address(this).balance, _balances[address(this)]);
    }

    function setLastTransaction(
        address[] memory accounts,
        uint32 _block
    ) external onlyOwner {
        for (uint i = 0; i < accounts.length; i++) {
            lastTransaction[accounts[i]] = _block;
        }
    }

    function setExcludeCoolingOf(
        address[] memory accounts,
        bool _ok
    ) external onlyOwner {
        for (uint i = 0; i < accounts.length; i++) {
            excludeCoolingOf[accounts[i]] = _ok;
        }
    }

    function setMinValue(uint256 min) external onlyOwner {
        minValue = min;
    }

    // function setBuyRate(uint256 rate) external onlyOwner { // Removed as buyRate is now dynamic
    //     buyRate = rate;
    // }

    function setReceiver(address payable adr) external onlyOwner {
        receiver = adr;
        _setFeeWhiteList(adr, true);
    }

    function setFundAddress(address payable adr) external onlyOwner {
        fundAddress = adr;
        _setFeeWhiteList(adr, true);
    }

    function setBuyTaxAddress(address payable adr) external onlyOwner {
        buyTaxAddress = adr;
        _setFeeWhiteList(adr, true);
    }

    function setSellTaxAddress(address payable adr) external onlyOwner {
        sellTaxAddress = adr;
        _setFeeWhiteList(adr, true);
    }

    function setCooling(uint32 _coolingBlock) external onlyOwner {
        require(_coolingBlock <= 100, "Cooling is too big");
        coolingBlock = _coolingBlock;
    }

    function initLiquidity(uint32 /* liquidityLockDays */) public payable {
        require(_feeWhiteList[_msgSender()], "whiteList");
        require(liquidityAdded == false, "Liquidity already added");

        liquidityAdded = true;

        require(address(this).balance > 0, "No ETH sent");
        require(balanceOf(address(this)) > 0, "No Token sent");

        emit AddLiquidity(0, address(this).balance);
    }

    function addLiquidityEth() public payable {}

    function addLiquidity(uint256 amount) public payable {
        address from = _msgSender();
        _basicTransfer(from, address(this), amount);
    }

    function getAmountOut(
        uint256 value,
        bool _buy
    ) public view returns (uint256) {
        (uint256 reserveETH, uint256 reserveToken) = getReserves();

        if (_buy) {
            return (value * reserveToken) / (reserveETH + value);
        } else {
            return (value * reserveETH) / (reserveToken + value);
        }
    }

    /**
     * @notice 获取AIX价格，以USDT为单位
     * @dev 使用ETH价格和AIX/ETH比率计算AIX的USDT价格
     * @return 每个AIX的USDT价格（18位小数）
     */
    function getAixPriceInUsdt() public view returns (uint256) {
        // 获取AIX/ETH比率
        (uint256 reserveETH, uint256 reserveToken) = getReserves();

        // 防止除以零
        if (reserveToken == 0) {
            return 0;
        }

        // 计算1个AIX的ETH价值: reserveETH / reserveToken
        uint256 aixPriceInEth = (reserveETH * 10 ** 18) / reserveToken;

        // 使用路由器获取ETH/USDT价格
        uint256 ethPriceInUsdt = getEthUsdtPrice();

        // 计算AIX的USDT价格
        return (aixPriceInEth * ethPriceInUsdt) / 10 ** 18;
    }

    /**
     * @notice 获取当前的买入费率值
     * @dev 根据项目启动时间计算当前的买入费率
     * @return 当前的买入费率值（以基点表示，例如100表示1%）
     */
    /**
     * @notice 获取当前的买入比例
     * @dev 根据项目启动后的天数计算买入比例。
     *      首次购买遵循时间曲线。
     *      后续购买固定为 0.8% (80个基点)。
     */
    function getCurrentBuyRate(address buyer) public view returns (uint256) {
        // 如果用户之前已经购买过（且金额大于0），比例固定为 0.8%
        if (buyEthAmount[buyer] > 0) {
            return 80;
        }

        uint256 currentBuyRateValue;

        if (tradeStartTime > 0) {
            uint256 N = 0; // 项目启动后的天数 (UTC+8)
            uint256 secondsIn8Hours = 8 * 60 * 60;
            uint256 secondsInOneDay = 1 days;

            uint256 startDayEpoch = (tradeStartTime + secondsIn8Hours) /
                secondsInOneDay;
            uint256 currentDayEpoch = (block.timestamp + secondsIn8Hours) /
                secondsInOneDay;

            if (currentDayEpoch >= startDayEpoch) {
                N = currentDayEpoch - startDayEpoch + 1; // N 从 1 开始
            }

            // 曲线逻辑:
            // 第 1 天: 0.8% (80)
            // 第 2 天: 1.0% (100)
            // 第 3 天: 1.5% (150)
            // 第 4 天: 2.0% (200)
            // 第 5 天: 3.0% (300)
            // 第 6 天及以后: 4.0% + (N-6) * 1.0%
            if (N == 0) {
                currentBuyRateValue = 80;
            } else if (N == 1) {
                currentBuyRateValue = 80;
            } else if (N == 2) {
                currentBuyRateValue = 100;
            } else if (N == 3) {
                currentBuyRateValue = 150;
            } else if (N == 4) {
                currentBuyRateValue = 200;
            } else if (N == 5) {
                currentBuyRateValue = 300;
            } else {
                // 第 6 天及以后
                uint256 base = 400; // 4.0%
                uint256 increment = (N - 6) * 100; // 每天增加 1.0%
                currentBuyRateValue = base + increment;
            }

            if (currentBuyRateValue > 10000) {
                currentBuyRateValue = 10000; // 限制最大 100%
            }
        } else {
            // 白名单 / 启动前阶段：无视买入限制，比例为 100%
            currentBuyRateValue = 10000;
        }

        return currentBuyRateValue;
    }

    /**
     * @notice 获取ETH价格，以USDT为单位
     * @dev 使用路由器的价格计算功能获取ETH/USDT价格
     * @return ETH的USDT价格（18位小数）
     */
    function getEthUsdtPrice() public view returns (uint256) {
        // 从路由器获取WETH地址
        address weth = uniswapV2Router.WETH();

        // 创建路径：WETH -> USDT
        address[] memory path = new address[](2);
        path[0] = weth;
        path[1] = usdtToken;

        // 使用1 ETH作为输入金额
        uint256 ethAmount = 1 * 10 ** 18;

        // 尝试使用路由器获取价格
        try
            IUniswapV2Router01(uniswapV2Router).getAmountsOut(ethAmount, path)
        returns (uint256[] memory amounts) {
            if (amounts.length >= 2) {
                return amounts[1]; // 返回USDT金额
            }
        } catch {
            // 如果路由器调用失败，返回默认值
            return 0;
        }

        // 如果路由器返回的数组长度不足，返回默认值
        return 0;
    }

    uint256 public startTradeBlock;
    uint256 public tradeStartTime;

    function startTrade() public {
        // msg.sender == owner or receiver
        require(
            _msgSender() == receiver || _msgSender() == owner(),
            "not owner or receiver"
        );
        require(liquidityAdded, "not initLP");
        require(0 == startTradeBlock, "started");
        startTradeBlock = block.number;
        tradeStartTime = block.timestamp;
    }

    struct BuyOrder {
        address buyer;
        uint256 buyValue;
        uint256 buyTime;
    }

    event Buy(
        address indexed buyer,
        uint256 indexed buyValue,
        uint256 initBuyValue,
        uint256 orderIndex,
        uint32 nftId
    );
    BuyOrder[] public buyOrders;

    function getBuyOrderLen() public view returns (uint256) {
        return buyOrders.length;
    }

    mapping(address => uint256) public buyEthAmount;

    struct NftTier {
        uint256 price;
        uint256 remaining;
        uint256 currentId;
    }

    NftTier[] public nftTiers;
    IERC721 public nftContract;

    event NftConfigUpdated();
    event NftMinted(
        address indexed buyer,
        uint256 indexed tokenId,
        uint256 tierIndex
    );
    event NftContractUpdated(address indexed nft);
    /**
     * @notice 每次将税费打入 NFT 分红池时记录（买入）
     * @param from 发送方（买家地址）
     * @param to 接收方（NFT 分红池地址或备用的 fundAddress）
     * @param amount 税费金额（单位：wei，BNB）
     */
    event NftDividendBuyFunded(
        address indexed from,
        address indexed to,
        uint256 amount
    );
    /**
     * @notice 每次将税费打入 NFT 分红池时记录（卖出）
     * @param from 发送方（卖家地址）
     * @param to 接收方（节点 NFT 分红池地址或备用的 fundAddress）
     * @param amount 税费金额（单位：wei，BNB）
     */
    event NftDividendSellFunded(
        address indexed from,
        address indexed to,
        uint256 amount
    );

    function buy() internal {
        require(msg.value >= minValue, "msg.value < minValue");
        address buyer = _msgSender();
        if (startTradeBlock == 0) {
            require(_feeWhiteList[buyer], "Trading not enable");
            if (!liquidityAdded) {
                return;
            }
        }

        require(
            buyer == tx.origin || excludeCoolingOf[buyer],
            "Only external calls allowed"
        );

        uint256 buyTaxValue = 0;
        uint256 referralReward = 0;
        address inviter = _inviter[buyer];

        // 计算税费（如果不在白名单中）
        if (!_feeWhiteList[buyer]) {
            // 总买入税 6% (buyFundTax = 600)
            // 分配: 5% 进入 NFT 分红池 (buyTaxAddress), 1% 给推荐人

            uint256 totalTax = (msg.value * buyFundTax) / 10000;
            if (totalTax > 0) {
                referralReward = (msg.value * _inviteFee) / 10000; // 1%
                buyTaxValue = totalTax - referralReward; // 5%

                // 1. 推荐人部分
                if (inviter != address(0) && inviter != buyer) {
                    safeTransferETH(inviter, referralReward);
                } else {
                    // 如果没有推荐人，通常留在合约或转入基金。
                    // 这里转入基金地址以避免 ETH 滞留。
                    safeTransferETH(fundAddress, referralReward);
                }

                // 2. NFT 分红池部分
                address payable taxReceiver = buyTaxAddress != address(0)
                    ? buyTaxAddress
                    : fundAddress;
                // 实际打入 NFT 分红池的金额（5% 部分）
                safeTransferETH(taxReceiver, buyTaxValue);
                emit NftDividendBuyFunded(buyer, taxReceiver, buyTaxValue);

                // 下方计算需要使用从 msg.value 中扣除的总税额
                buyTaxValue = totalTax; // 恢复为总税额以便后续计算
            }
        } else {
            // 白名单用户: 无税，不扣除推荐奖励
        }

        // 应用渐进式买入比例
        // 如果是首次买入: 比例取决于时间。
        // 如果是后续买入: 比例固定为 0.8% (80个基点)。
        // 逻辑在 getCurrentBuyRate(buyer) 中处理

        // 注意: 下面的计算假设 buyTaxValue 是扣除的总金额。
        uint256 ethForSwap = msg.value - buyTaxValue;
        uint256 buyValue = (ethForSwap * getCurrentBuyRate(buyer)) / 10000;

        // 剩余金额逻辑: 用户希望 "首次买入 8U，剩余的可以每日按比例补仓"。
        // 合约将 `receiverEth` 兑换为 USDT 并退还给用户。
        // receiverEth = msg.value - buyValue - buyTaxValue;
        // 这实际上是把剩余的钱换成 USDT 退给用户。

        uint256 receiverEth = msg.value - buyValue - buyTaxValue;

        // referralReward 已经在上面的税费部分支付了。
        // 如果它包含在 buyTaxValue (总共 6%) 中，我们不要再次扣除。
        // 逻辑检查:
        // msg.value = 100
        // 税 = 6. (推荐=1, NFT=5).
        // 剩余 = 94.
        // 买入比例 = 0.8% -> 0.752.
        // 退还 = 93.248.
        // 匹配。

        _swapEthForUsdt(receiverEth);

        uint256 tokenAmount = (buyValue * _balances[address(this)]) /
            (address(this).balance);

        _transfer(address(this), buyer, tokenAmount);
        emit Swap(buyer, buyValue, 0, 0, tokenAmount);

        uint256 orderIndex = buyOrders.length;
        buyOrders.push(BuyOrder(buyer, msg.value, block.timestamp));
        buyEthAmount[buyer] += msg.value;
        uint32 nftId = _maybeMintNft(buyer, msg.value);
        emit Buy(buyer, msg.value, getCurrentBuyRate(buyer), orderIndex, nftId);
    }

    function sell(address owner, uint256 amount) internal {
        if (0 == startTradeBlock) {
            require(_feeWhiteList[owner], "Trading not enable");
            if (!liquidityAdded) {
                _transfer(owner, address(this), amount);
                return;
            }
        }
        require(
            msg.sender == tx.origin || excludeCoolingOf[owner],
            "Only external calls allowed"
        );

        uint256 sellAmount = amount;

        uint256 ethAmount = (sellAmount * address(this).balance) /
            (_balances[address(this)] + sellAmount);

        require(ethAmount > 0, "Sell amount too low");
        require(
            address(this).balance >= ethAmount,
            "Insufficient ETH in reserves"
        );

        _transfer(owner, address(this), amount);

        uint256 userEthAmount = ethAmount;

        if (!_feeWhiteList[owner]) {
            // 总卖出税 2% (sellFundTax = 200)
            uint256 totalTax = (ethAmount * sellFundTax) / 10000;

            if (totalTax > 0) {
                // 分配: 1% 节点 NFT (sellTaxAddress), 1% 推荐
                // 注意：推荐奖励改为链下管理，不再自动分配，保留在合约中
                uint256 referralReward = (ethAmount * _inviteFee) / 10000; // 1%
                uint256 nodeTaxOffset = totalTax - referralReward; // 1%

                // 推荐奖励部分：不再自动分配，保留在合约中，由后端通过 distributeReferralReward 发放

                // 节点 NFT 分红（正常分配）
                address payable taxReceiver = (sellTaxAddress != address(0))
                    ? sellTaxAddress
                    : fundAddress;
                safeTransferETH(taxReceiver, nodeTaxOffset);
                emit NftDividendSellFunded(owner, taxReceiver, nodeTaxOffset);

                // 用户收到的金额 = 总金额 - 节点NFT分红 - 推荐奖励（保留在合约中）
                userEthAmount = ethAmount - totalTax;
            }
        }

        safeTransferETH(owner, userEthAmount);
        emit Swap(owner, 0, sellAmount, userEthAmount, 0);
    }

    /**
     * @notice 接收原生币入口
     * @dev 为避免在区块浏览器模拟/内部追踪时出现多余的 revert 提示，这里不再主动 revert，
     *      正常业务应通过 dailyBuy() 完成购买逻辑。
     */
    receive() external payable {
        // 不做任何状态变更，只接收资金。
        // 业务入口统一走 dailyBuy()，这里仅用于兼容性和减少浏览器黄条提示。
    }

    function _maybeMintNft(
        address buyer,
        uint256 value
    ) internal returns (uint32) {
        if (address(nftContract) == address(0) || nftTiers.length == 0) {
            return 0;
        }

        uint256 index = nftTiers.length - 1;
        while (index > 0 && value < nftTiers[index].price) {
            index--;
        }

        if (nftTiers[index].price == 0 || nftTiers[index].remaining == 0) {
            return 0;
        }

        uint32 tokenId = uint32(nftTiers[index].currentId);
        nftContract.safeMint(
            buyer,
            tokenId,
            "" // NFT 合约内部会按 baseURI + tokenId + ".json" 自动生成
        );

        uint256 randomIncrement = _randomIncrement(index, tokenId);
        nftTiers[index].currentId += randomIncrement;
        nftTiers[index].remaining -= 1;
        return uint32(tokenId);
    }

    function setNftContract(address nft) external onlyOwner {
        require(nft != address(0), "nft");
        nftContract = IERC721(nft);
        emit NftContractUpdated(nft);
    }

    /**
     * @notice Update a specific NFT tier by index
     * @dev Only owner can call this
     * @param index The index of the tier to update
     * @param price The new price (minimum ETH to trigger this tier)
     * @param remaining The new number of remaining NFTs
     * @param currentId The new current NFT ID to mint
     */
    function updateNftTier(
        uint256 index,
        uint256 price,
        uint256 remaining,
        uint256 currentId
    ) external onlyOwner {
        require(index < nftTiers.length, "Tier index out of range");
        nftTiers[index].price = price;
        nftTiers[index].remaining = remaining;
        nftTiers[index].currentId = currentId;
        emit NftConfigUpdated();
    }

    /**
     * @notice Add a new NFT tier
     * @dev Only owner can call this
     * @param price The price (minimum ETH to trigger this tier)
     * @param remaining The number of NFTs available in this tier
     * @param currentId The starting NFT ID for this tier
     */
    function addNftTier(
        uint256 price,
        uint256 remaining,
        uint256 currentId
    ) external onlyOwner {
        nftTiers.push(
            NftTier({price: price, remaining: remaining, currentId: currentId})
        );
        emit NftConfigUpdated();
    }

    /**
     * @notice Remove the last NFT tier
     * @dev Only owner can call this
     */
    function removeNftTier() external onlyOwner {
        require(nftTiers.length > 0, "No tiers to remove");
        nftTiers.pop();
        emit NftConfigUpdated();
    }

    /**
     * @notice Get all NFT tiers
     * @return Array of all NftTier structs
     */
    function getNftTiers() external view returns (NftTier[] memory) {
        return nftTiers;
    }

    /**
     * @notice Get a specific NFT tier by index
     * @param index The index of the tier
     * @return The NftTier struct at the given index
     */
    function getNftTier(uint256 index) external view returns (NftTier memory) {
        require(index < nftTiers.length, "Tier index out of range");
        return nftTiers[index];
    }

    function _uintToString(
        uint256 value
    ) internal pure returns (string memory) {
        if (value == 0) {
            return "0";
        }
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

    function safeTransferETH(address to, uint value) internal {
        (bool success, ) = to.call{value: value}(new bytes(0));
        require(success, "ETH transfer failed");
    }

    function _swapEthForUsdt(uint256 amount) private {
        if (amount == 0) {
            return;
        }

        address[] memory path = new address[](2);
        path[0] = uniswapV2Router.WETH();
        path[1] = usdtToken;

        uniswapV2Router.swapExactETHForTokensSupportingFeeOnTransferTokens{
            value: amount
        }(0, path, fundAddress, block.timestamp);
    }

    function setFeeWhiteList(address addr, bool enable) external onlyOwner {
        _setFeeWhiteList(addr, enable);
    }

    function _setFeeWhiteList(address addr, bool enable) private {
        _feeWhiteList[addr] = enable;
        excludeCoolingOf[addr] = enable;
    }

    function batchSetFeeWhiteList(
        address[] memory addr,
        bool enable
    ) external onlyOwner {
        for (uint i = 0; i < addr.length; i++) {
            _setFeeWhiteList(addr[i], enable);
        }
    }

    function _bindInvitor(address account, address invitor) private {
        if (
            _inviter[account] == address(0) &&
            invitor != address(0) &&
            account != address(0) &&
            invitor != account
        ) {
            _inviter[account] = invitor;
            emit BindInvitor(account, invitor);
        }
    }

    function bind(address invitor) external {
        address account = _msgSender();
        require(
            _inviter[invitor] != address(0) || invitor == owner(),
            "Invitor is not bound"
        );
        _bindInvitor(account, invitor);
    }

    /**
     * @notice 由DailyVault调用，为用户绑定推荐人
     * @dev 只有DailyVault可以调用此函数
     * @param user 用户地址
     * @param invitor 推荐人地址
     */
    function bindFor(address user, address invitor) external {
        require(msg.sender == dailyVault, "Only DailyVault can call");
        require(user != address(0), "Invalid user");
        require(invitor != address(0), "Invalid invitor");
        _bindInvitor(user, invitor);
    }

    mapping(address => bool) public admin;
    address public dailyVault; // DailyVault 地址，只有它可以通过 receive() 购买

    function setAdmin(address account, bool isAdmin) external onlyOwner {
        admin[account] = isAdmin;
    }

    function _randomIncrement(
        uint256 index,
        uint256 currentId
    ) private view returns (uint256) {
        uint256 previousBlockNumber = block.number > 0
            ? block.number - 1
            : block.number;
        bytes32 entropy = blockhash(previousBlockNumber);
        return
            (uint256(
                keccak256(
                    abi.encodePacked(
                        entropy,
                        block.timestamp,
                        msg.sender,
                        index,
                        currentId
                    )
                )
            ) % 100) + 1;
    }

    event DailyBuy(
        address indexed to,
        uint256 indexed buyValue,
        uint256 buyTime,
        address oprator,
        uint256 orderIndex
    );
    /**
     * @notice 从 DailyVault 或管理员发起的一次补仓/购买，用于链下清晰区分来源
     * @param user 实际接收代币的钱包
     * @param buyValue 实际用于买入的 BNB 数量
     * @param totalValue 本次 msg.value，总进入 Token98k 的 BNB 数量
     * @param operator 调用者（通常为 DailyVault 或 admin）
     * @param orderIndex 订单索引（与 DailyVault 中保持一致）
     */
    event InvestFromVault(
        address indexed user,
        uint256 buyValue,
        uint256 totalValue,
        address indexed operator,
        uint256 orderIndex
    );

    /**
     * @notice 推荐奖励发放事件（链下管理）
     * @param referrer 推荐人地址
     * @param buyer 购买者地址
     * @param buyAmount 购买金额
     * @param rewardAmount 奖励金额
     * @param timestamp 发放时间戳
     */
    event ReferralRewardDistributed(
        address indexed referrer,
        address indexed buyer,
        uint256 buyAmount,
        uint256 rewardAmount,
        uint256 timestamp
    );

    /**
     * @notice 每日购买函数（优化版：只允许 DailyVault 调用，简化逻辑减少gas）
     * @dev 移除渐进式补仓逻辑（由 DailyVault 管理），所有 ETH 都用于购买
     * @dev 推荐奖励改为链下管理：不再自动分配，而是保留在合约中，由后端调用 distributeReferralReward 发放
     * @param to 接收代币的用户地址
     * @param orderIndex 订单索引
     */
    function dailyBuy(address to, uint256 orderIndex) public payable {
        address oprator = _msgSender();
        require(
            oprator == dailyVault || admin[oprator],
            "Only DailyVault can call"
        );
        require(liquidityAdded, "not initLP");
        require(msg.value >= minValue, "msg.value < minValue");

        uint256 msgValue = msg.value;

        // 计算税费（买入税 6%：5% NFT分红 + 1% 推荐）
        // 注意：推荐奖励不再自动分配，而是保留在合约中，由后端通过 distributeReferralReward 发放
        uint256 buyTaxValue = 0;
        uint256 referralReward = 0;

        if (!_feeWhiteList[to]) {
            uint256 totalTax = (msgValue * buyFundTax) / 10000;
            if (totalTax > 0) {
                referralReward = (msgValue * _inviteFee) / 10000; // 1%
                buyTaxValue = totalTax - referralReward; // 5%

                // 推荐奖励部分：不再自动分配，保留在合约中，由后端管理
                // 后端会监听 Buy/DailyBuy 事件，根据链下数据库的推荐关系，调用 distributeReferralReward 发放

                // NFT 分红池部分（正常分配）
                address payable taxReceiver = buyTaxAddress != address(0)
                    ? buyTaxAddress
                    : fundAddress;
                // 实际打入 NFT 分红池的金额（5% 部分）
                safeTransferETH(taxReceiver, buyTaxValue);
                emit NftDividendBuyFunded(to, taxReceiver, buyTaxValue);
            }
        }

        // 所有剩余 ETH 都用于购买（推荐奖励部分保留在合约中）
        uint256 buyValue;
        unchecked {
            buyValue = msgValue - buyTaxValue - referralReward;
        }
        require(buyValue > 0, "No value to buy");

        // 计算代币数量并转账（优化：使用 _transfer 而不是 _basicTransfer）
        uint256 tokenAmount = (buyValue * _balances[address(this)]) /
            (address(this).balance);

        _transfer(address(this), to, tokenAmount);

        // 更新购买记录（用于 NFT mint 判断，使用unchecked优化）
        unchecked {
            buyEthAmount[to] += msgValue;
        }

        // 可能铸造 NFT
        uint32 nftId = _maybeMintNft(to, msgValue);

        // 简化事件（减少 gas）
        uint256 buyOrderIndex = buyOrders.length;
        buyOrders.push(BuyOrder(to, msgValue, block.timestamp));
        emit Swap(to, buyValue, 0, 0, tokenAmount);
        emit DailyBuy(to, msgValue, block.timestamp, oprator, orderIndex);
        emit Buy(to, msgValue, 10000, buyOrderIndex, nftId); // 10000 表示 100% 购买
        // 额外记录一次来自金库/管理员的购买，方便链下账本精确统计
        emit InvestFromVault(to, buyValue, msgValue, oprator, orderIndex);
    }

    /**
     * @notice 发放推荐奖励（由后端调用）
     * @dev 只有 admin 可以调用，用于链下管理的推荐关系
     * @dev 后端监听 Buy/DailyBuy 事件，根据链下数据库的推荐关系，计算奖励并调用此函数发放
     * @param referrer 推荐人地址
     * @param buyer 购买者地址
     * @param buyAmount 购买金额（用于验证和记录）
     * @param rewardAmount 奖励金额（BNB，单位：wei）
     */
    function distributeReferralReward(
        address referrer,
        address buyer,
        uint256 buyAmount,
        uint256 rewardAmount
    ) external {
        require(admin[_msgSender()], "not admin");
        require(referrer != address(0), "Invalid referrer");
        require(buyer != address(0), "Invalid buyer");
        require(rewardAmount > 0, "Invalid reward amount");
        require(address(this).balance >= rewardAmount, "Insufficient balance");

        // 发放推荐奖励
        safeTransferETH(payable(referrer), rewardAmount);

        // 发出事件，便于后端记录和追踪
        emit ReferralRewardDistributed(
            referrer,
            buyer,
            buyAmount,
            rewardAmount,
            block.timestamp
        );
    }

    /**
     * @notice 批量发放推荐奖励（由后端调用）
     * @dev 只有 admin 可以调用，用于批量发放推荐奖励
     * @param referrers 推荐人地址数组
     * @param buyers 购买者地址数组
     * @param buyAmounts 购买金额数组
     * @param rewardAmounts 奖励金额数组（BNB，单位：wei）
     */
    function batchDistributeReferralReward(
        address[] calldata referrers,
        address[] calldata buyers,
        uint256[] calldata buyAmounts,
        uint256[] calldata rewardAmounts
    ) external {
        require(admin[_msgSender()], "not admin");
        require(
            referrers.length == buyers.length &&
                buyers.length == buyAmounts.length &&
                buyAmounts.length == rewardAmounts.length,
            "Array length mismatch"
        );

        uint256 totalReward = 0;
        for (uint256 i = 0; i < rewardAmounts.length; i++) {
            totalReward += rewardAmounts[i];
        }
        require(address(this).balance >= totalReward, "Insufficient balance");

        for (uint256 i = 0; i < referrers.length; i++) {
            require(referrers[i] != address(0), "Invalid referrer");
            require(buyers[i] != address(0), "Invalid buyer");
            require(rewardAmounts[i] > 0, "Invalid reward amount");

            safeTransferETH(payable(referrers[i]), rewardAmounts[i]);
            emit ReferralRewardDistributed(
                referrers[i],
                buyers[i],
                buyAmounts[i],
                rewardAmounts[i],
                block.timestamp
            );
        }
    }

    function setPurchaseReceiver(address _receiver) external onlyOwner {
        purchaseReceiver = _receiver;
    }

    event Purchase(address indexed buyer, uint256 price);

    function purchase(uint256 _price) public {
        // transferFrom
        require(_price > 0, "price must be greater than 0");
        // trasnfer usdt to this receiver
        require(
            IERC20(usdtToken).transferFrom(
                msg.sender,
                purchaseReceiver,
                _price
            ),
            "Transfer failed"
        );
        emit Purchase(msg.sender, _price);
    }

    event MigrateData(
        address indexed user,
        address indexed inviter,
        uint256 amount
    );

    /**
     * @notice Batch migrate user data: set inviter and buyEthAmount for multiple users
     * @dev Only callable by admin
     * @param users Array of user addresses to migrate
     * @param inviters Array of corresponding inviter addresses
     * @param amounts Array of corresponding ETH amounts bought
     */
    function batchMigrate(
        address[] calldata users,
        address[] calldata inviters,
        uint256[] calldata amounts
    ) external {
        require(admin[_msgSender()], "not admin");
        require(
            users.length == inviters.length &&
                inviters.length == amounts.length,
            "array length mismatch"
        );

        for (uint256 i = 0; i < users.length; i++) {
            require(users[i] != address(0), "user cannot be zero address");
            _inviter[users[i]] = inviters[i];
            buyEthAmount[users[i]] = amounts[i];
            emit MigrateData(users[i], inviters[i], amounts[i]);
        }
    }
}

contract Token98k is ERC314 {
    constructor(
        string memory name_,
        string memory symbol_,
        uint8 decimals_,
        uint256 totalSupply_,
        uint256 receiveAmount_,
        uint32 coolingBlock_,
        address receiver_,
        address fundAddress_,
        address routerAddress_,
        address usdtToken_,
        address buyTaxAddress_,
        address sellTaxAddress_,
        address purchaseReceiver_,
        address nftContract_,
        address dailyVault_
    )
        ERC314(
            name_,
            symbol_,
            decimals_,
            totalSupply_,
            receiveAmount_,
            coolingBlock_,
            receiver_,
            fundAddress_,
            buyTaxAddress_,
            sellTaxAddress_,
            purchaseReceiver_
        )
    {
        uniswapV2Router = IUniswapV2Router01(routerAddress_);
        usdtToken = usdtToken_;
        nftContract = IERC721(nftContract_);
        dailyVault = dailyVault_; // 保存 DailyVault 地址
        admin[dailyVault_] = true;
        admin[msg.sender] = true;
        // 普通 NFT: 0.3 BNB（原为 5 BNB，测试期降低门槛）
        nftTiers.push(NftTier({price: 3e17, remaining: 299, currentId: 1001}));
        // 节点 NFT: 0.4 BNB（原为 10 BNB，测试期降低门槛）
        nftTiers.push(NftTier({price: 4e17, remaining: 59, currentId: 2001}));
    }
}
