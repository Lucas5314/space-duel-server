const db = require("../database/db");

async function hasPurchaseToken(purchaseToken) {
    const result = await db.query(
        `SELECT 1
         FROM google_purchases
         WHERE purchase_token = $1
         LIMIT 1`,
        [purchaseToken]
    );

    return result.rows.length > 0;
}

async function registerSubscriptionPurchase({
    playerId,
    productId,
    purchaseToken,
    noAdsUntil
}) {
    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const purchaseResult = await client.query(
            `INSERT INTO google_purchases
                (player_id, product_id, purchase_token, coins)
             VALUES
                ($1, $2, $3, 0)
             ON CONFLICT (purchase_token)
             DO UPDATE SET
                player_id = EXCLUDED.player_id,
                product_id = EXCLUDED.product_id
             RETURNING *`,
            [
                playerId,
                productId,
                purchaseToken
            ]
        );

        const playerResult = await client.query(
            `UPDATE players
             SET no_ads_until = GREATEST(COALESCE(no_ads_until, NOW()), $2::timestamptz),
                 premium_purchase_token = $3
             WHERE id = $1
             RETURNING *`,
            [
                playerId,
                noAdsUntil,
                purchaseToken
            ]
        );

        await client.query("COMMIT");

        return {
            purchase: purchaseResult.rows[0] || null,
            player: playerResult.rows[0] || null
        };
    } catch (err) {
        await client.query("ROLLBACK");
        throw err;
    } finally {
        client.release();
    }
}

module.exports = {
    hasPurchaseToken,
    registerSubscriptionPurchase
};