// ================================
// GOOGLE PLAY - SUSCRIPCIONES
// ================================

const SUBSCRIPTION_PLANS = {

    premium: {
        productId: "premium",
        defaultPlanId: "premium-mensual",
        grantDays: 30
    }

};


// ================================
// OBTENER Y VALIDAR SUSCRIPCIÓN
// ================================

function getSubscriptionConfig(productId) {

    return SUBSCRIPTION_PLANS[productId] || null;

}

function isValidSubscription(productId) {

    return Boolean(
        SUBSCRIPTION_PLANS[productId]
    );

}


module.exports = {

    SUBSCRIPTION_PLANS,
    getSubscriptionConfig,
    isValidSubscription

};