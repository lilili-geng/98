// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);

    function balanceOf(address account) external view returns (uint256);

    function transfer(address to, uint256 amount) external returns (bool);

    function transferFrom(
        address from,
        address to,
        uint256 amount
    ) external returns (bool);
}

interface IUniswapV2Router01 {
    function swapExactTokensForETHSupportingFeeOnTransferTokens(
        uint amountIn,
        uint amountOutMin,
        address[] calldata path,
        address to,
        uint deadline
    ) external;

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

    function WETH() external pure returns (address);
}

interface IToken98k {
    function dailyBuy(address to, uint256 orderIndex) external payable;

    function tradeStartTime() external view returns (uint256);

    function getCurrentBuyRate(address buyer) external view returns (uint256);

    // 获取用户的累计购买金额（用于判断是否是首次购买）
    function buyEthAmount(address buyer) external view returns (uint256);

    // 发放推荐奖励（由后端调用，链下管理推荐关系）
    function distributeReferralReward(
        address referrer,
        address buyer,
        uint256 buyAmount,
        uint256 rewardAmount
    ) external;
}

contract DailyVault {
    address public operator; // 脚本控制地址
    address public owner; // 管理员地址 (只能修改操作员，不能提款)

    address public token98k;
    address public usdtToken;
    address public routerAddress;

    // 用户投资记录
    struct UserInvestment {
        uint256 initialUsdt; // 初始投入金额(USDT)
        uint256 firstBuyTime; // 首次购买时间戳
        uint256 firstBuyAmount; // 首次购买金额(USDT)
        uint256 totalBought; // 已购买总金额(USDT)
        uint256 remainingAmount; // 剩余金额(USDT)
        uint256 lastBuyTime; // 上次补仓时间戳（用于判断24小时间隔）
        bool isActive; // 是否激活
    }

    mapping(address => UserInvestment) public userInvestments;
    address[] public investmentUsers; // 所有投资用户的地址列表

    // 注意：推荐关系已改为链下管理，不再在合约中存储
    // 保留以下字段用于向后兼容（如果需要）
    // mapping(address => address) public inviter; // 已弃用：推荐关系现在在链下管理
    // event BindInvitor(address indexed account, address indexed invitor); // 已弃用

    event DailyBuyExecuted(
        address indexed target,
        uint256 usdtAmount,
        uint256 ethAmount
    );
    event UserInvestmentCreated(
        address indexed user,
        uint256 initialUsdt,
        uint256 firstBuyTime
    );
    event UserInvestmentUpdated(
        address indexed user,
        uint256 remainingAmount,
        uint256 totalBought
    );
    event UserInvested(
        address indexed user,
        uint256 bnbAmount,
        uint256 usdtAmount,
        uint256 firstBuyAmount
    );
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

    modifier onlyOperator() {
        require(msg.sender == operator, "Not operator");
        _;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyOwnerOrOperator() {
        require(
            msg.sender == owner || msg.sender == operator,
            "Not owner or operator"
        );
        _;
    }

    constructor(address _operator, address _usdtToken, address _routerAddress) {
        owner = msg.sender;
        operator = _operator;
        usdtToken = _usdtToken;
        routerAddress = _routerAddress;
    }

    /**
     * @notice 【TESTNET ONLY】回收本合约持有的原生币（BNB/ETH）
     * @dev 仅部署者(owner)可调用；主网上线前务必删除/禁用。
     */
    function rescueETH(address payable to, uint256 amount) external onlyOwner {
        require(to != address(0), "to=0");
        require(address(this).balance >= amount, "insufficient ETH");
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit RescueETH(to, amount);
    }

    /**
     * @notice 【TESTNET ONLY】回收本合约持有的任意 ERC20（如 USDT）
     * @dev 仅部署者(owner)可调用；主网上线前务必删除/禁用。
     */
    function rescueToken(
        address token,
        address to,
        uint256 amount
    ) external onlyOwner {
        require(to != address(0), "to=0");
        require(token != address(0), "token=0");
        (bool success, ) = token.call(
            abi.encodeWithSelector(0xa9059cbb, to, amount) // transfer(address,uint256)
        );
        require(success, "Token transfer failed");
        emit RescueToken(token, to, amount);
    }

    /**
     * @notice 【TESTNET ONLY】一键全额回收本合约持有的原生币（BNB/ETH）
     * @dev 仅部署者(owner)可调用；主网上线前务必删除/禁用。
     */
    function rescueAllETH(address payable to) external onlyOwner {
        require(to != address(0), "to=0");
        uint256 amount = address(this).balance;
        (bool ok, ) = to.call{value: amount}("");
        require(ok, "ETH transfer failed");
        emit RescueAllETH(to, amount);
    }

    /**
     * @notice 【TESTNET ONLY】一键全额回收本合约持有的任意 ERC20（如 USDT）
     * @dev 仅部署者(owner)可调用；主网上线前务必删除/禁用。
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

    function setTokenContract(address _token98k) external onlyOwner {
        require(token98k == address(0), "Already set");
        token98k = _token98k;
    }

    /**
     * @notice 用户直接投资到DailyVault（优化版：渐进式补仓逻辑在这里实现）
     * @dev 用户发送BNB到合约，合约将BNB兑换为USDT，然后根据渐进式比例执行首次购买并记录投资
     *      剩余资金保留在合约中，用于后续每日补仓
     *      如果用户有推荐人，会在首次购买时绑定到Token98k
     * @param orderIndex 订单索引（用于跟踪）
     */
    function invest(uint256 orderIndex) external payable {
        investWithInvitor(orderIndex, address(0));
    }

    /**
     * @notice 用户投资（推荐关系改为链下管理）
     * @param orderIndex 订单索引（用于跟踪）
     */
    function investWithInvitor(
        uint256 orderIndex,
        address /* invitorAddress */ // 已弃用：推荐关系现在在链下管理，保留参数用于向后兼容
    ) public payable {
        require(msg.value > 0, "No BNB sent");
        require(token98k != address(0), "Token98k not set");

        address user = msg.sender;
        UserInvestment storage investment = userInvestments[user];

        // 如果用户已有投资记录，不允许再次投资
        require(!investment.isActive, "User already invested");

        // 注意：推荐关系已改为链下管理
        // invitorAddress 参数保留用于向后兼容，但不会在链上绑定
        // 后端会在用户注册时记录推荐关系，并在购买时根据链下数据库发放奖励

        // 1. 将BNB兑换为USDT（所有资金保存在合约中，不退回）
        uint256 usdtAmount = _swapEthToUsdt(msg.value);
        require(usdtAmount > 0, "USDT swap failed");

        // 2. 计算首次购买比例（根据用户是否是首次购买和当前时间）
        uint256 buyRate = _calculateBuyRate(user);
        uint256 firstBuyUsdt = (usdtAmount * buyRate) / 10000;
        uint256 remainingUsdt;
        unchecked {
            remainingUsdt = usdtAmount - firstBuyUsdt;
        }

        // 3. 将首次购买金额的USDT兑换为ETH并调用Token98k的dailyBuy
        if (firstBuyUsdt > 0) {
            uint256 ethAmount = _swapUsdtToEth(firstBuyUsdt);
            require(ethAmount > 0, "ETH swap failed");

            // 调用 Token98k 的 dailyBuy 函数（推荐奖励由后端通过 distributeReferralReward 发放）
            IToken98k(token98k).dailyBuy{value: ethAmount}(user, orderIndex);
        }

        // 4. 记录投资信息（剩余资金保存在合约中，用于后续补仓）
        investment.initialUsdt = usdtAmount;
        investment.firstBuyTime = block.timestamp;
        investment.firstBuyAmount = firstBuyUsdt;
        investment.totalBought = firstBuyUsdt;
        investment.remainingAmount = remainingUsdt;
        investment.lastBuyTime = block.timestamp;
        investment.isActive = true;

        investmentUsers.push(user);

        // 合并事件，减少gas
        emit UserInvestmentCreated(user, usdtAmount, block.timestamp);
        emit UserInvested(user, msg.value, usdtAmount, firstBuyUsdt);
    }

    /**
     * @notice 计算购买比例（渐进式逻辑从Token98k移到这里）
     * @dev 首次购买：根据交易开始时间动态计算；后续购买：固定0.8%
     */
    function _calculateBuyRate(address buyer) private view returns (uint256) {
        // 检查用户是否已经购买过
        uint256 previousBuyAmount = IToken98k(token98k).buyEthAmount(buyer);
        if (previousBuyAmount > 0) {
            // 后续购买固定为 0.8%
            return 80;
        }

        // 首次购买：根据交易开始时间动态计算
        uint256 tradeStartTime = IToken98k(token98k).tradeStartTime();
        if (tradeStartTime == 0) {
            // 交易未开始，白名单用户可以100%购买
            return 10000;
        }

        // 计算项目启动后的天数 (UTC+8)
        uint256 secondsIn8Hours = 8 * 60 * 60;
        uint256 secondsInOneDay = 1 days;
        uint256 startDayEpoch = (tradeStartTime + secondsIn8Hours) /
            secondsInOneDay;
        uint256 currentDayEpoch = (block.timestamp + secondsIn8Hours) /
            secondsInOneDay;
        uint256 N = 0;

        if (currentDayEpoch >= startDayEpoch) {
            N = currentDayEpoch - startDayEpoch + 1;
        }

        // 渐进式曲线逻辑
        if (N == 0 || N == 1) {
            return 80; // 0.8%
        } else if (N == 2) {
            return 100; // 1.0%
        } else if (N == 3) {
            return 150; // 1.5%
        } else if (N == 4) {
            return 200; // 2.0%
        } else if (N == 5) {
            return 300; // 3.0%
        } else {
            // 第 6 天及以后：4.0% + (N-6) * 1.0%
            uint256 base = 400;
            uint256 increment = (N - 6) * 100;
            uint256 rate = base + increment;
            return rate > 10000 ? 10000 : rate;
        }
    }

    /**
     * @notice 内部函数：将ETH兑换为USDT
     */
    function _swapEthToUsdt(uint256 ethAmount) private returns (uint256) {
        if (ethAmount == 0) {
            return 0;
        }

        address[] memory path = new address[](2);
        path[0] = IUniswapV2Router01(routerAddress).WETH();
        path[1] = usdtToken;

        uint256 balanceBefore = IERC20(usdtToken).balanceOf(address(this));

        IUniswapV2Router01(routerAddress)
            .swapExactETHForTokensSupportingFeeOnTransferTokens{
            value: ethAmount
        }(0, path, address(this), block.timestamp);

        uint256 balanceAfter = IERC20(usdtToken).balanceOf(address(this));
        return balanceAfter - balanceBefore;
    }

    /**
     * @notice 内部函数：将USDT兑换为ETH
     */
    function _swapUsdtToEth(uint256 usdtAmount) private returns (uint256) {
        if (usdtAmount == 0) {
            return 0;
        }

        // 授权路由合约
        IERC20(usdtToken).approve(routerAddress, usdtAmount);

        address[] memory path = new address[](2);
        path[0] = usdtToken;
        path[1] = IUniswapV2Router01(routerAddress).WETH();

        uint256 balanceBefore = address(this).balance;

        IUniswapV2Router01(routerAddress)
            .swapExactTokensForETHSupportingFeeOnTransferTokens(
                usdtAmount,
                0,
                path,
                address(this),
                block.timestamp
            );

        uint256 balanceAfter = address(this).balance;
        return balanceAfter - balanceBefore;
    }

    /**
     * @notice 记录用户投资（保留用于向后兼容，但建议使用invest函数）
     * @dev 从Token98k合约的buy函数中调用，记录用户的初始投资
     * @param user 用户地址
     * @param initialUsdt 初始投入金额(USDT)
     * @param firstBuyAmount 首次购买金额(USDT)
     */
    function recordUserInvestment(
        address user,
        uint256 initialUsdt,
        uint256 firstBuyAmount
    ) external {
        // 只有Token98k合约可以调用
        require(msg.sender == token98k, "Only Token98k can call");
        require(user != address(0), "Invalid user");
        require(initialUsdt > 0, "Invalid amount");

        UserInvestment storage investment = userInvestments[user];

        // 如果用户还没有投资记录，创建新记录
        if (!investment.isActive) {
            investment.initialUsdt = initialUsdt;
            investment.firstBuyTime = block.timestamp;
            investment.firstBuyAmount = firstBuyAmount;
            investment.totalBought = firstBuyAmount;
            investment.remainingAmount = initialUsdt - firstBuyAmount;
            investment.lastBuyTime = block.timestamp; // 初始化上次购买时间
            investment.isActive = true;

            investmentUsers.push(user);
            emit UserInvestmentCreated(user, initialUsdt, block.timestamp);
        } else {
            // 如果已有记录，更新首次购买信息（理论上不应该发生）
            investment.firstBuyAmount = firstBuyAmount;
            investment.totalBought = firstBuyAmount;
            investment.remainingAmount = initialUsdt - firstBuyAmount;
            investment.lastBuyTime = block.timestamp;
        }
    }

    /**
     * @notice 为指定用户执行每日补仓（内部函数，优化版）
     * @dev 内部补仓逻辑，优化gas：减少存储操作，合并事件
     * @param targetUser 需要补仓的目标用户
     * @param orderIndex 订单跟踪索引
     */
    function _executeDailyBuyInternal(
        address targetUser,
        uint256 orderIndex
    ) internal {
        require(token98k != address(0), "Token98k not set");

        UserInvestment storage investment = userInvestments[targetUser];
        require(investment.isActive, "User has no investment");
        require(investment.remainingAmount > 0, "No remaining amount");

        // 计算本次补仓金额（固定0.8%，由calculateDailyBuyAmount处理）
        uint256 usdtAmount = calculateDailyBuyAmount(targetUser);
        require(usdtAmount > 0, "No amount to buy");
        require(
            usdtAmount <= investment.remainingAmount,
            "Amount exceeds remaining"
        );

        // 检查合约USDT余额
        require(
            IERC20(usdtToken).balanceOf(address(this)) >= usdtAmount,
            "Insufficient USDT"
        );

        // 1. 授权路由合约
        IERC20(usdtToken).approve(routerAddress, usdtAmount);

        // 2. 将 USDT 兑换为 ETH
        uint256 ethReceived = _swapUsdtToEth(usdtAmount);
        require(ethReceived > 0, "No ETH received from swap");

        // 3. 调用 Token98k 的 dailyBuy 函数（优化版，直接购买）
        IToken98k(token98k).dailyBuy{value: ethReceived}(
            targetUser,
            orderIndex
        );

        // 4. 更新用户投资记录（优化：使用unchecked减少gas）
        unchecked {
            investment.totalBought += usdtAmount;
            investment.remainingAmount -= usdtAmount;
        }
        investment.lastBuyTime = block.timestamp;

        // 如果剩余金额为0，标记为已完成
        if (investment.remainingAmount == 0) {
            investment.isActive = false;
        }

        // 合并事件，减少gas
        emit DailyBuyExecuted(targetUser, usdtAmount, ethReceived);
        emit UserInvestmentUpdated(
            targetUser,
            investment.remainingAmount,
            investment.totalBought
        );
    }

    /**
     * @notice 为指定用户执行每日补仓
     * @dev 只有操作员（脚本）可以调用
     * @param targetUser 需要补仓的目标用户
     * @param orderIndex 订单跟踪索引
     */
    function executeDailyBuy(
        address targetUser,
        uint256 orderIndex
    ) external onlyOperator {
        _executeDailyBuyInternal(targetUser, orderIndex);
    }

    /**
     * @notice 计算用户本次应该补仓的金额
     * @dev 根据用户上次补仓时间判断，统一使用链上时间戳
     * @param user 用户地址
     * @return 本次补仓金额(USDT)
     */
    function calculateDailyBuyAmount(
        address user
    ) public view returns (uint256) {
        UserInvestment memory investment = userInvestments[user];
        if (!investment.isActive || investment.remainingAmount == 0) {
            return 0;
        }

        // 统一使用链上时间戳判断：距离上次补仓必须超过24小时
        // 如果lastBuyTime为0，说明是首次购买，需要距离firstBuyTime超过24小时
        uint256 lastBuy = investment.lastBuyTime > 0
            ? investment.lastBuyTime
            : investment.firstBuyTime;

        if (block.timestamp < lastBuy + 1 days) {
            return 0;
        }

        // 计算购买比例：首次购买后，每天固定使用初始投入金额的0.8%进行补仓
        // 例如：用户初始投入100 USDT，首次购买后，每天补仓 = 100 * 0.8% = 0.8 USDT
        uint256 buyRate = 80; // 0.8% = 80个基点

        // 计算本次购买金额（基于初始投入金额的0.8%）
        uint256 dailyBuyAmount = (investment.initialUsdt * buyRate) / 10000;

        // 如果计算出的金额超过剩余金额，使用剩余金额
        if (dailyBuyAmount > investment.remainingAmount) {
            dailyBuyAmount = investment.remainingAmount;
        }

        return dailyBuyAmount;
    }

    /**
     * @notice 获取需要补仓的用户列表
     * @dev 返回所有需要补仓的用户地址
     * @return 需要补仓的用户地址数组
     */
    function getUsersNeedingBuy() external view returns (address[] memory) {
        address[] memory eligibleUsers = new address[](investmentUsers.length);
        uint256 count = 0;

        for (uint256 i = 0; i < investmentUsers.length; i++) {
            address user = investmentUsers[i];
            if (calculateDailyBuyAmount(user) > 0) {
                eligibleUsers[count] = user;
                count++;
            }
        }

        // 调整数组大小
        address[] memory result = new address[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = eligibleUsers[i];
        }

        return result;
    }

    // /**
    //  * @notice 获取用户投资信息
    //  * @param user 用户地址
    //  * @return 用户投资信息
    //  */
    function getUserInvestment(
        address user
    )
        external
        view
        returns (
            uint256 initialUsdt,
            uint256 firstBuyTime,
            uint256 firstBuyAmount,
            uint256 totalBought,
            uint256 remainingAmount,
            uint256 lastBuyTime,
            bool isActive
        )
    {
        UserInvestment memory investment = userInvestments[user];
        return (
            investment.initialUsdt,
            investment.firstBuyTime,
            investment.firstBuyAmount,
            investment.totalBought,
            investment.remainingAmount,
            investment.lastBuyTime,
            investment.isActive
        );
    }

    /**
     * @notice 调试用：不受24小时限制，强制为指定用户执行一笔补仓
     * @dev 仅 owner 或 operator 可调用，正式上线主网前建议移除或限制为测试网使用
     * @param targetUser 需要补仓的目标用户
     * @param orderIndex 订单跟踪索引
     */
    function debugForceDailyBuy(
        address targetUser,
        uint256 orderIndex
    ) external onlyOwnerOrOperator {
        require(token98k != address(0), "Token98k not set");

        UserInvestment storage investment = userInvestments[targetUser];
        require(investment.isActive, "User has no investment");
        require(investment.remainingAmount > 0, "No remaining amount");

        // 按正常规则使用 0.8% 比例进行一次补仓，但不检查24小时间隔
        uint256 buyRate = 80; // 0.8% = 80 个基点
        uint256 usdtAmount = (investment.initialUsdt * buyRate) / 10000;

        // 不允许超过剩余金额
        if (usdtAmount > investment.remainingAmount) {
            usdtAmount = investment.remainingAmount;
        }
        require(usdtAmount > 0, "No amount to buy");

        // 检查合约USDT余额
        require(
            IERC20(usdtToken).balanceOf(address(this)) >= usdtAmount,
            "Insufficient USDT"
        );

        // 授权路由并兑换为ETH
        IERC20(usdtToken).approve(routerAddress, usdtAmount);
        uint256 ethReceived = _swapUsdtToEth(usdtAmount);
        require(ethReceived > 0, "No ETH received from swap");

        // 调用 Token98k 的 dailyBuy
        IToken98k(token98k).dailyBuy{value: ethReceived}(
            targetUser,
            orderIndex
        );

        // 更新用户投资记录
        investment.totalBought += usdtAmount;
        investment.remainingAmount -= usdtAmount;
        investment.lastBuyTime = block.timestamp;

        if (investment.remainingAmount == 0) {
            investment.isActive = false;
        }

        emit DailyBuyExecuted(targetUser, usdtAmount, ethReceived);
        emit UserInvestmentUpdated(
            targetUser,
            investment.remainingAmount,
            investment.totalBought
        );
    }

    /**
     * @notice 接收USDT（当用户首次购买时，剩余金额会转入此合约）
     * @dev 从Token98k合约接收USDT（保留用于向后兼容）
     */
    function receiveUsdt(uint256 amount) external view {
        require(msg.sender == token98k, "Only Token98k can send USDT");
        require(amount > 0, "Invalid amount");
        // USDT会自动转入此合约（通过ERC20 transfer实现）
    }

    function setOperator(address _operator) external onlyOwner {
        operator = _operator;
    }

    // 回退函数以接收来自路由器的 ETH
    receive() external payable {}
}
