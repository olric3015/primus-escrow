// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title PromoEscrow
/// @notice Escrow for paid X (Twitter) promo posts, settled with a Primus zkTLS attestation.
///         A brand locks a payment for a specific post. After the minimum live period,
///         the creator submits a Primus attestation proving the post is still live, was
///         written by the agreed account and contains the agreed tag. The payment is then
///         released to the creator. If no valid proof arrives before the deadline,
///         the brand can take the payment back.
/// @dev    Testnet demo. Signature verification follows Primus' open-source
///         PrimusZKTLS.verifyAttestation (same encoding). It is done in this contract
///         because the Primus testnet contracts currently register a different attestor
///         than the one that signs attestations from zktls-core-sdk.
contract PromoEscrow {
    // ---------------------------------------------------------------- Primus types
    struct AttNetworkRequest {
        string url;
        string header;
        string method;
        string body;
    }

    struct AttNetworkResponseResolve {
        string keyName;
        string parseType;
        string parsePath;
    }

    struct Attestor {
        address attestorAddr;
        string url;
    }

    struct Attestation {
        address recipient;
        AttNetworkRequest request;
        AttNetworkResponseResolve[] reponseResolve; // spelling as in Primus contracts
        string data;
        string attConditions;
        uint64 timestamp; // milliseconds
        string additionParams;
        Attestor[] attestors;
        bytes[] signatures;
    }

    // ---------------------------------------------------------------- Escrow types
    enum Status {
        None,
        Open,
        Paid,
        Refunded
    }

    struct Deal {
        address brand;
        address creator;
        uint96 amount;
        uint64 createdAt; // seconds
        uint64 minLiveSeconds; // proof must be taken at least this long after createdAt
        uint64 deadline; // seconds; after this the brand can refund
        Status status;
        string tweetId;
        string handle; // X screen_name, without "@", case-sensitive as X returns it
        string tag; // text the post must contain, e.g. "@primus_labs"
    }

    // ---------------------------------------------------------------- Storage
    address public immutable attestor;
    uint256 public dealCount;
    mapping(uint256 => Deal) public deals;

    string private constant URL_PREFIX = "https://cdn.syndication.twimg.com/tweet-result?id=";
    string private constant URL_SUFFIX = "&token=a";

    // ---------------------------------------------------------------- Events
    event DealCreated(
        uint256 indexed id,
        address indexed brand,
        address indexed creator,
        uint256 amount,
        string tweetId,
        string handle,
        string tag,
        uint64 minLiveSeconds,
        uint64 deadline
    );
    event DealPaid(uint256 indexed id, address indexed creator, uint256 amount, uint64 proofTimestamp);
    event DealRefunded(uint256 indexed id, address indexed brand, uint256 amount);

    // ---------------------------------------------------------------- Errors
    error InvalidParams();
    error NotOpen();
    error NotBrand();
    error TooEarly();
    error DeadlinePassed();
    error DeadlineNotReached();
    error WrongRecipient();
    error WrongUrl();
    error WrongResolves();
    error BadSignature();
    error WrongAuthor();
    error WrongTweet();
    error TagMissing();
    error TransferFailed();

    uint256 private locked = 1;

    modifier nonReentrant() {
        require(locked == 1, "reentrant");
        locked = 2;
        _;
        locked = 1;
    }

    constructor(address attestor_) {
        if (attestor_ == address(0)) revert InvalidParams();
        attestor = attestor_;
    }

    // ---------------------------------------------------------------- Brand side
    /// @notice Lock a payment for one promo post.
    function createDeal(
        address creator,
        string calldata tweetId,
        string calldata handle,
        string calldata tag,
        uint64 minLiveSeconds,
        uint64 deadline
    ) external payable returns (uint256 id) {
        if (
            creator == address(0) || msg.value == 0 || msg.value > type(uint96).max || !_isDigits(tweetId)
                || bytes(handle).length == 0 || bytes(tag).length == 0
                || deadline <= block.timestamp + minLiveSeconds
        ) revert InvalidParams();

        id = ++dealCount;
        deals[id] = Deal({
            brand: msg.sender,
            creator: creator,
            amount: uint96(msg.value),
            createdAt: uint64(block.timestamp),
            minLiveSeconds: minLiveSeconds,
            deadline: deadline,
            status: Status.Open,
            tweetId: tweetId,
            handle: handle,
            tag: tag
        });

        emit DealCreated(id, msg.sender, creator, msg.value, tweetId, handle, tag, minLiveSeconds, deadline);
    }

    /// @notice Take the payment back if no valid proof was submitted before the deadline.
    function refund(uint256 id) external nonReentrant {
        Deal storage d = deals[id];
        if (d.status != Status.Open) revert NotOpen();
        if (msg.sender != d.brand) revert NotBrand();
        if (block.timestamp <= d.deadline) revert DeadlineNotReached();

        d.status = Status.Refunded;
        uint256 amount = d.amount;
        emit DealRefunded(id, d.brand, amount);
        _send(d.brand, amount);
    }

    // ---------------------------------------------------------------- Creator side
    /// @notice Submit a Primus attestation and release the payment to the creator.
    /// @dev Anyone may submit; funds always go to the creator stored in the deal.
    function claim(uint256 id, Attestation calldata att) external nonReentrant {
        Deal storage d = deals[id];
        if (d.status != Status.Open) revert NotOpen();
        if (block.timestamp > d.deadline) revert DeadlinePassed();

        uint64 proofSeconds = att.timestamp / 1000;
        if (proofSeconds < d.createdAt + d.minLiveSeconds) revert TooEarly();

        _checkProof(att, d.creator, d.tweetId, d.handle, d.tag);

        d.status = Status.Paid;
        uint256 amount = d.amount;
        emit DealPaid(id, d.creator, amount, att.timestamp);
        _send(d.creator, amount);
    }

    /// @notice Dry-run of every proof check except timing. Reverts with the failing reason.
    function checkProof(
        Attestation calldata att,
        address creator,
        string calldata tweetId,
        string calldata handle,
        string calldata tag
    ) external view returns (bool) {
        _checkProof(att, creator, tweetId, handle, tag);
        return true;
    }

    // ---------------------------------------------------------------- Proof checks
    function _checkProof(
        Attestation calldata att,
        address creator,
        string memory tweetId,
        string memory handle,
        string memory tag
    ) internal view {
        if (att.recipient != creator) revert WrongRecipient();

        // 1. The proof must be about exactly this post, from the X endpoint.
        string memory expectedUrl = string.concat(URL_PREFIX, tweetId, URL_SUFFIX);
        if (keccak256(bytes(att.request.url)) != keccak256(bytes(expectedUrl))) revert WrongUrl();

        // 2. The revealed keys must map to the expected JSON fields, so "author" really is
        //    the screen name and "text" really is the post text.
        _checkResolves(att.reponseResolve);

        // 3. Signed by the Primus attestor.
        _verifySignature(att);

        // 4. Content checks on the revealed data.
        string memory data = att.data;
        if (!_contains(data, string.concat('"author":"', handle, '"'), 0)) revert WrongAuthor();
        if (!_contains(data, string.concat('"id":"', tweetId, '"'), 0)) revert WrongTweet();
        (bool found, uint256 textStart) = _indexOf(data, '"text":"', 0);
        if (!found || !_contains(data, tag, textStart + 8)) revert TagMissing();
    }

    function _checkResolves(AttNetworkResponseResolve[] calldata r) internal pure {
        if (r.length != 4) revert WrongResolves();
        if (!_eq(r[0].keyName, "id") || !_eq(r[0].parsePath, "$.id_str")) revert WrongResolves();
        if (!_eq(r[1].keyName, "author") || !_eq(r[1].parsePath, "$.user.screen_name")) revert WrongResolves();
        if (!_eq(r[2].keyName, "text") || !_eq(r[2].parsePath, "$.text")) revert WrongResolves();
        if (!_eq(r[3].keyName, "created_at") || !_eq(r[3].parsePath, "$.created_at")) revert WrongResolves();
    }

    /// @dev Same message encoding as PrimusZKTLS.encodeAttestation.
    function _verifySignature(Attestation calldata att) internal view {
        if (att.signatures.length != 1 || att.signatures[0].length != 65) revert BadSignature();

        bytes32 reqHash =
            keccak256(abi.encodePacked(att.request.url, att.request.header, att.request.method, att.request.body));

        bytes memory packed;
        for (uint256 i = 0; i < att.reponseResolve.length; i++) {
            packed = abi.encodePacked(
                packed, att.reponseResolve[i].keyName, att.reponseResolve[i].parseType, att.reponseResolve[i].parsePath
            );
        }
        bytes32 resHash = keccak256(packed);

        bytes32 digest = keccak256(
            abi.encodePacked(
                att.recipient, reqHash, resHash, att.data, att.attConditions, att.timestamp, att.additionParams
            )
        );

        if (_recover(digest, att.signatures[0]) != attestor) revert BadSignature();
    }

    function _recover(bytes32 digest, bytes calldata sig) internal pure returns (address) {
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        if (v < 27) v += 27;
        // reject malleable signatures (upper-half s)
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        return ecrecover(digest, v, r, s);
    }

    // ---------------------------------------------------------------- Helpers
    function _send(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    function _eq(string calldata a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function _isDigits(string calldata s) internal pure returns (bool) {
        bytes calldata b = bytes(s);
        if (b.length == 0 || b.length > 20) return false;
        for (uint256 i = 0; i < b.length; i++) {
            if (b[i] < "0" || b[i] > "9") return false;
        }
        return true;
    }

    function _contains(string memory hay, string memory needle, uint256 from) internal pure returns (bool found) {
        (found,) = _indexOf(hay, needle, from);
    }

    function _indexOf(string memory hay, string memory needle, uint256 from)
        internal
        pure
        returns (bool, uint256)
    {
        bytes memory h = bytes(hay);
        bytes memory n = bytes(needle);
        if (n.length == 0 || h.length < n.length) return (false, 0);
        for (uint256 i = from; i + n.length <= h.length; i++) {
            bool ok = true;
            for (uint256 j = 0; j < n.length; j++) {
                if (h[i + j] != n[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) return (true, i);
        }
        return (false, 0);
    }
}
