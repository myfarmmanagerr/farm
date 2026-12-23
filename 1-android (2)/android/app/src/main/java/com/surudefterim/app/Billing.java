package com.surudefterim.app;

import android.app.Activity;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Google Play aboneliği. Sonuçlar sayfaya window.onBilling ile döner:
 * {products:[{id,basePlan,price,micros,currency,period}], purchases:[{products,token,state}], pending, error}.
 * "purchases" her zaman hesabın güncel listesinin tamamıdır. Tüm yöntemler ana iş parçacığında çağrılır.
 */
class Billing implements PurchasesUpdatedListener {
    private final Activity activity;
    private final Consumer<JSONObject> page;
    private final BillingClient client;
    private final Map<String, ProductDetails> products = new HashMap<>();
    private final List<Runnable> waiting = new ArrayList<>();
    private boolean connecting;

    Billing(Activity activity, Consumer<JSONObject> page) {
        this.activity = activity;
        this.page = page;
        client = BillingClient.newBuilder(activity)
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
    }

    /** Ürün fiyatlarını ve sahip olunan abonelikleri sorar. */
    void query(String idsJson) {
        List<String> ids = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(idsJson);
            for (int i = 0; i < a.length(); i++) ids.add(a.getString(i));
        } catch (JSONException e) {
            return;
        }
        whenReady(() -> {
            loadProducts(ids, null);
            purchases();
        });
    }

    /** Sahip olunan abonelikleri sayfaya bildirir; onaylanmamış olanları onaylar. */
    void purchases() {
        whenReady(() -> owned(list -> {
            JSONArray out = new JSONArray();
            try {
                for (Purchase p : list) {
                    boolean bought = p.getPurchaseState() == Purchase.PurchaseState.PURCHASED;
                    if (bought && !p.isAcknowledged()) {
                        // onaylanmayan satın alma Google tarafından birkaç gün içinde iade edilir
                        client.acknowledgePurchase(
                                AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(),
                                result -> { });
                    }
                    out.put(new JSONObject()
                            .put("products", new JSONArray(p.getProducts()))
                            .put("token", p.getPurchaseToken())
                            .put("state", bought ? "purchased" : "pending"));
                }
            } catch (JSONException e) {
                fail();
                return;
            }
            send("purchases", out);
        }));
    }

    void buy(String productId, String basePlan) {
        whenReady(() -> {
            if (products.containsKey(productId)) launch(productId, basePlan);
            else loadProducts(Collections.singletonList(productId), () -> launch(productId, basePlan));
        });
    }

    void close() {
        waiting.clear();
        client.endConnection();
    }

    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> list) {
        activity.runOnUiThread(() -> {
            int code = result.getResponseCode();
            if (code == BillingClient.BillingResponseCode.USER_CANCELED) return;
            if (code == BillingClient.BillingResponseCode.OK
                    || code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                if (list != null) {
                    for (Purchase p : list) {
                        if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                            send("pending", true);
                            break;
                        }
                    }
                }
                purchases();
            } else {
                fail();
            }
        });
    }

    private void whenReady(Runnable action) {
        if (client.isReady()) {
            action.run();
            return;
        }
        waiting.add(action);
        if (connecting) return;
        connecting = true;
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                activity.runOnUiThread(() -> {
                    connecting = false;
                    List<Runnable> run = new ArrayList<>(waiting);
                    waiting.clear();
                    if (run.isEmpty()) return;
                    if (ok(result)) for (Runnable r : run) r.run();
                    else fail();
                });
            }

            @Override
            public void onBillingServiceDisconnected() {
                activity.runOnUiThread(() -> connecting = false);
            }
        });
    }

    private void loadProducts(List<String> ids, Runnable then) {
        if (ids.isEmpty()) return;
        List<QueryProductDetailsParams.Product> wanted = new ArrayList<>();
        for (String id : ids) {
            wanted.add(QueryProductDetailsParams.Product.newBuilder()
                    .setProductId(id)
                    .setProductType(BillingClient.ProductType.SUBS)
                    .build());
        }
        client.queryProductDetailsAsync(
                QueryProductDetailsParams.newBuilder().setProductList(wanted).build(),
                (result, details) -> activity.runOnUiThread(() -> {
                    if (!ok(result)) {
                        fail();
                        return;
                    }
                    JSONArray out = new JSONArray();
                    try {
                        for (ProductDetails d : details.getProductDetailsList()) {
                            products.put(d.getProductId(), d);
                            if (d.getSubscriptionOfferDetails() == null) continue;
                            for (ProductDetails.SubscriptionOfferDetails o : d.getSubscriptionOfferDetails()) {
                                if (o.getOfferId() != null) continue; // yalnız temel plan fiyatı gösterilir
                                List<ProductDetails.PricingPhase> phases = o.getPricingPhases().getPricingPhaseList();
                                ProductDetails.PricingPhase price = phases.get(phases.size() - 1);
                                out.put(new JSONObject()
                                        .put("id", d.getProductId())
                                        .put("basePlan", o.getBasePlanId())
                                        .put("price", price.getFormattedPrice())
                                        .put("micros", price.getPriceAmountMicros())
                                        .put("currency", price.getPriceCurrencyCode())
                                        .put("period", price.getBillingPeriod()));
                            }
                        }
                    } catch (JSONException e) {
                        fail();
                        return;
                    }
                    // tek ürünlük sorgu (satın alma öncesi) sayfadaki listeyi daraltmasın
                    if (then == null) send("products", out);
                    else then.run();
                }));
    }

    private void owned(Consumer<List<Purchase>> then) {
        client.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(),
                (result, list) -> activity.runOnUiThread(() -> {
                    if (ok(result)) then.accept(list);
                    else fail();
                }));
    }

    @SuppressWarnings("deprecation")
    private void launch(String productId, String basePlan) {
        ProductDetails details = products.get(productId);
        String offer = null;
        if (details != null && details.getSubscriptionOfferDetails() != null) {
            for (ProductDetails.SubscriptionOfferDetails o : details.getSubscriptionOfferDetails()) {
                if (o.getOfferId() == null && o.getBasePlanId().equals(basePlan)) offer = o.getOfferToken();
            }
        }
        if (offer == null) {
            fail();
            return;
        }
        String token = offer;
        owned(list -> {
            BillingFlowParams.Builder flow = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(Collections.singletonList(
                            BillingFlowParams.ProductDetailsParams.newBuilder()
                                    .setProductDetails(details)
                                    .setOfferToken(token)
                                    .build()));
            // başka bir pakete geçişte eski abonelik yenisiyle değiştirilir (iki kez ücret alınmaz)
            for (Purchase p : list) {
                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    flow.setSubscriptionUpdateParams(BillingFlowParams.SubscriptionUpdateParams.newBuilder()
                            .setOldPurchaseToken(p.getPurchaseToken())
                            .build());
                    break;
                }
            }
            BillingResult result = client.launchBillingFlow(activity, flow.build());
            if (!ok(result)) fail();
        });
    }

    private static boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private void fail() {
        send("error", true);
    }

    private void send(String key, Object value) {
        if (activity.isDestroyed()) return;
        try {
            page.accept(new JSONObject().put(key, value));
        } catch (JSONException ignored) { }
    }
}
