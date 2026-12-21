package com.nocorre.app.gps;

import android.Manifest;
import android.content.Context;
import android.content.ComponentName;
import android.content.Intent;
import android.location.Location;
import android.os.Build;
import android.util.Log;

import androidx.lifecycle.Observer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONException;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;

import android.net.Uri;
import android.provider.Settings;

import android.content.BroadcastReceiver;
import android.content.IntentFilter;

import org.json.JSONObject;

import com.nocorre.app.UberOverlayService;
import com.nocorre.app.UberAccessibilityService;
import com.nocorre.app.OverlayService;
import com.nocorre.app.VehicleCostHelper;

@CapacitorPlugin(
    name = "NativeGps",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION
            }
        ),
        @Permission(
            alias = "notifications",
            strings = {
                Manifest.permission.POST_NOTIFICATIONS
            }
        )
    }
)
public class NativeGpsPlugin extends Plugin {


    private static final String PENDING_LOCATIONS_FILE =
            "gps_pending_locations.log";

    private static final String SHIFT_STATE_FILE =
            "shift_state.json";

    private static final String TAG =
            "NativeGpsPlugin";
    private static final String OVERLAY_PREFS = "overlay_settings";
    private static final String KEY_UBER_OVERLAY_ENABLED = "uber_overlay_enabled";
    private static final String KEY_RED_PRICE_PER_KM = "red_price_per_km";
    private static final String KEY_GREEN_PRICE_PER_KM = "green_price_per_km";
    private static final String KEY_RED_HOURLY_RATE = "red_hourly_rate";
    private static final String KEY_GREEN_HOURLY_RATE = "green_hourly_rate";


    private LocationRepository locationRepository;
    private Observer<Location> locationObserver;
    

        private BroadcastReceiver uberTripReceiver;

    @Override
    public void load() {

        super.load();

        locationRepository =
                LocationRepository.getInstance();

        uberTripReceiver = new BroadcastReceiver() {

    @Override
    public void onReceive(Context context, Intent intent) {

        JSObject trip = new JSObject();

        trip.put(
                "fare",
                intent.getDoubleExtra("fare", 0)
        );

        trip.put(
                "pickupDistanceKm",
                intent.getDoubleExtra("pickupDistanceKm", 0)
        );

        trip.put(
                "pickupTime",
                intent.getStringExtra("pickupTime")
        );

        trip.put(
                "tripDistanceKm",
                intent.getDoubleExtra("tripDistanceKm", 0)
        );

        trip.put(
                "tripTime",
                intent.getStringExtra("tripTime")
        );

        trip.put(
                "origin",
                intent.getStringExtra("origin")
        );

        trip.put(
                "destination",
                intent.getStringExtra("destination")
        );

        notifyListeners(
                "uberTrip",
                trip,
                true
        );

        boolean overlayEnabled = context
                .getSharedPreferences(OVERLAY_PREFS, Context.MODE_PRIVATE)
                .getBoolean(KEY_UBER_OVERLAY_ENABLED, true);
        if (!overlayEnabled || !Settings.canDrawOverlays(context)) {
            Log.d(TAG, "Overlay de corrida desativado ou sem permissão; não será exibido.");
            return;
        }

        try {

    Intent overlayIntent =
        new Intent(
                getContext(),
                UberOverlayService.class
        );


    overlayIntent.putExtra(
            "trip",
            trip.toString()
    );


    getContext()
            .startService(
                    overlayIntent
            );


    Log.d(
            TAG,
            "Overlay Uber iniciado pelo Android"
    );


} catch(Exception e) {

    Log.e(
            TAG,
            "Erro iniciando overlay automaticamente",
            e
    );

}
    }
};

IntentFilter filter =
        new IntentFilter("UBER_NEW_TRIP");

if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    getContext().registerReceiver(
            uberTripReceiver,
            filter,
            Context.RECEIVER_NOT_EXPORTED
    );
} else {
    getContext().registerReceiver(
            uberTripReceiver,
            filter
    );
}

        locationObserver = location -> {

            if (location != null) {

                JSObject ret = new JSObject();

                ret.put(
                        "latitude",
                        location.getLatitude()
                );

                ret.put(
                        "longitude",
                        location.getLongitude()
                );

                ret.put(
                        "speed",
                        location.getSpeed()
                );

                ret.put(
                        "accuracy",
                        location.getAccuracy()
                );


                notifyListeners(
                        "locationUpdate",
                        ret,
                        true
                );
            }
        };


        getActivity().runOnUiThread(() ->
            locationRepository
                .getLocationData()
                .observeForever(locationObserver)
        );
    }



    @PluginMethod
    public void startGps(PluginCall call) {

        if (
            getPermissionState("location")
            != PermissionState.GRANTED
        ) {

            requestPermissionForAlias(
                    "location",
                    call,
                    "permissionCallback"
            );

        } else {

            permissionCallback(call);
        }
    }



    @PermissionCallback
    private void permissionCallback(
            PluginCall call
    ) {

        if (
            getPermissionState("location")
            != PermissionState.GRANTED
        ) {

            call.reject(
                    "Location permission is required to start GPS."
            );

            return;
        }


        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            &&
            getPermissionState("notifications")
            != PermissionState.GRANTED
        ) {

            requestPermissionForAlias(
                    "notifications",
                    call,
                    "notificationPermissionCallback"
            );

            return;
        }


        startGpsService(call);
    }

    /**
     * A denied notification permission must not prevent a location foreground
     * service from starting. Android still allows foreground services without
     * POST_NOTIFICATIONS; the user can manage the service from system UI.
     */
    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        startGpsService(call);
    }



    private void startGpsService(
            PluginCall call
    ) {

        Intent serviceIntent =
                new Intent(
                        getContext(),
                        NativeGpsService.class
                );


        if (
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ) {

            getContext()
                .startForegroundService(serviceIntent);

        } else {

            getContext()
                .startService(serviceIntent);
        }


        call.resolve();
    }




    @PluginMethod
public void stopGps(
        PluginCall call
) {

    try {
        NativeGpsService service = NativeGpsService.getInstance();
        if (service != null) {
            service.stopLocationUpdates();
        }

        Intent gpsIntent =
                new Intent(
                        getContext(),
                        NativeGpsService.class
                );
        gpsIntent.setAction(NativeGpsService.ACTION_STOP_GPS);

        getContext()
                .stopService(
                        gpsIntent
                );



        Intent overlayIntent =
                new Intent(
                        getContext(),
                        OverlayService.class
                );

        Intent uberIntent =
        new Intent(
                getContext(),
                UberOverlayService.class
        );

        getContext()
                .stopService(
                        uberIntent
                );

        getContext()
                .stopService(
                        overlayIntent
                );



        call.resolve();



    } catch(Exception e) {


        Log.e(
                TAG,
                "Erro ao parar GPS",
                e
        );


        call.reject(
                "Erro ao finalizar turno: "
                +
                e.getMessage()
        );

    }
}




    @PluginMethod
    public void isGpsRunning(
            PluginCall call
    ) {

        JSObject ret =
                new JSObject();


        ret.put(
                "isRunning",
                NativeGpsService.isRunning
        );


        call.resolve(ret);
    }





    /**
     * Retorna distância calculada pelo serviço nativo
     */
    @PluginMethod
    public void getDistance(
            PluginCall call
    ) {

        try {

            float distanceMeters = 0f;


            NativeGpsService service =
                    NativeGpsService.getInstance();



            if(service != null) {

                distanceMeters =
                        service.getAccumulatedDistanceMeters();


            } else {


                android.content.SharedPreferences prefs =
                        getContext()
                        .getSharedPreferences(
                                "gps_state",
                                Context.MODE_PRIVATE
                        );


                distanceMeters =
                        prefs.getFloat(
                                "distance",
                                0f
                        );
            }



            JSObject ret =
                    new JSObject();


            ret.put(
                    "meters",
                    distanceMeters
            );


            ret.put(
                    "kilometers",
                    distanceMeters / 1000f
            );


            call.resolve(ret);



        } catch(Exception e) {


            Log.e(
                    TAG,
                    "Erro buscando distância",
                    e
            );


            call.reject(
                    "Erro buscando distância"
            );
        }
    }





    @PluginMethod
    public void resetDistance(
            PluginCall call
    ) {

        try {


            NativeGpsService service =
                    NativeGpsService.getInstance();



            if(service != null) {


                service.resetDistance();


            } else {


                getContext()
                .getSharedPreferences(
                        "gps_state",
                        Context.MODE_PRIVATE
                )
                .edit()
                .remove("distance")
                .commit();

            }


            call.resolve();



        } catch(Exception e) {


            Log.e(
                    TAG,
                    "Erro resetando distância",
                    e
            );


            call.reject(
                    "Erro resetando distância"
            );
        }
    }




    @PluginMethod
    public void restoreState(
            PluginCall call
    ) {


        JSObject ret =
                new JSObject();


        try {


            NativeGpsService service =
                    NativeGpsService.getInstance();


            float distanceMeters = 0f;



            if(service != null) {


                distanceMeters =
                        service.getAccumulatedDistanceMeters();


            } else {


                android.content.SharedPreferences prefs =
                        getContext()
                        .getSharedPreferences(
                                "gps_state",
                                Context.MODE_PRIVATE
                        );


                distanceMeters =
                        prefs.getFloat(
                                "distance",
                                0f
                        );
            }



            ret.put(
                    "accumulatedDistance",
                    distanceMeters / 1000f
            );



            call.resolve(ret);



        } catch(Exception e) {


            Log.e(
                    TAG,
                    "Erro restaurando estado",
                    e
            );


            call.reject(
                    "Erro restaurando estado"
            );
        }
    }
        @PluginMethod
    public void getShiftState(
            PluginCall call
    ) {

        Context context =
                getContext();


        try (
            FileInputStream fis =
                    context.openFileInput(SHIFT_STATE_FILE);

            InputStreamReader inputStreamReader =
                    new InputStreamReader(fis);

            BufferedReader bufferedReader =
                    new BufferedReader(inputStreamReader)
        ) {


            StringBuilder stringBuilder =
                    new StringBuilder();


            String line;


            while (
                (line = bufferedReader.readLine())
                != null
            ) {

                stringBuilder.append(line);

            }


            JSObject json =
                    new JSObject(
                            stringBuilder.toString()
                    );


            call.resolve(json);



        } catch (
                IOException |
                JSONException e
        ) {


            call.resolve(null);

        }
    }




    @PluginMethod
    public void setShiftState(
            PluginCall call
    ) {

        Context context =
                getContext();


        try (
            FileOutputStream fos =
                    context.openFileOutput(
                            SHIFT_STATE_FILE,
                            Context.MODE_PRIVATE
                    )
        ) {


            fos.write(
                    call.getData()
                    .toString()
                    .getBytes()
            );


            call.resolve();



        } catch(IOException e) {


            call.reject(
                    "Error saving shift state",
                    e
            );

        }
    }




    @PluginMethod
    public void clearShiftState(
            PluginCall call
    ) {

        Context context =
                getContext();



        if(
            context.deleteFile(
                    SHIFT_STATE_FILE
            )
        ) {


            call.resolve();


        } else {


            File file =
                    new File(
                            context.getFilesDir(),
                            SHIFT_STATE_FILE
                    );


            if(!file.exists()) {


                call.resolve();


            } else {


                call.reject(
                        "Error deleting shift state file"
                );

            }
        }
    }




    @PluginMethod
    public void clearGpsLog(
            PluginCall call
    ) {


        Context context =
                getContext();



        if(
            context.deleteFile(
                    PENDING_LOCATIONS_FILE
            )
        ) {


            call.resolve();



        } else {


            File file =
                    new File(
                            context.getFilesDir(),
                            PENDING_LOCATIONS_FILE
                    );



            if(!file.exists()) {


                call.resolve();



            } else {


                call.reject(
                        "Error clearing GPS log"
                );

            }
        }
    }






    @PluginMethod
    public void canDrawOverlays(
            PluginCall call
    ) {


        JSObject ret =
                new JSObject();


        ret.put(
                "granted",
                Settings.canDrawOverlays(
                        getContext()
                )
        );


        call.resolve(ret);

    }

    @PluginMethod
    public void isAccessibilityServiceEnabled(PluginCall call) {
        boolean enabled = false;
        String enabledServices = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        );

        if (enabledServices != null) {
            String expectedPackage = getContext().getPackageName();
            String expectedClass = UberAccessibilityService.class.getName();
            for (String service : enabledServices.split(":")) {
                ComponentName component = ComponentName.unflattenFromString(service);
                if (component != null
                        && expectedPackage.equals(component.getPackageName())
                        && expectedClass.equals(component.getClassName())) {
                    enabled = true;
                    break;
                }
            }
        }

        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void openAccessibilitySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Não foi possível abrir as configurações de acessibilidade", error);
        }
    }

    @PluginMethod
    public void setUberOverlayEnabled(PluginCall call) {
        boolean enabled = call.getBoolean("enabled", true);
        getContext().getSharedPreferences(OVERLAY_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_UBER_OVERLAY_ENABLED, enabled)
                .apply();

        if (!enabled) {
            getContext().stopService(new Intent(getContext(), UberOverlayService.class));
        }
        call.resolve();
    }

    @PluginMethod
    public void setRideOfferCriteria(PluginCall call) {
        double redPricePerKm = call.getDouble("redPricePerKm", 1.98);
        double greenPricePerKm = call.getDouble("greenPricePerKm", 2.20);
        double redHourlyRate = call.getDouble("redHourlyRate", 36.0);
        double greenHourlyRate = call.getDouble("greenHourlyRate", 40.0);

        if (redPricePerKm < 0 || greenPricePerKm <= redPricePerKm
                || redHourlyRate < 0 || greenHourlyRate <= redHourlyRate) {
            call.reject("Critérios de oferta inválidos");
            return;
        }

        getContext().getSharedPreferences(OVERLAY_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putFloat(KEY_RED_PRICE_PER_KM, (float) redPricePerKm)
                .putFloat(KEY_GREEN_PRICE_PER_KM, (float) greenPricePerKm)
                .putFloat(KEY_RED_HOURLY_RATE, (float) redHourlyRate)
                .putFloat(KEY_GREEN_HOURLY_RATE, (float) greenHourlyRate)
                .apply();
        call.resolve();
    }

    @PluginMethod
    public void clearAccountLocalData(PluginCall call) {
        try {
            getContext()
                    .getSharedPreferences("nocorre_vehicle_prefs", Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .apply();
            getContext()
                    .getSharedPreferences(OVERLAY_PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .clear()
                    .apply();
            call.resolve();
        } catch (Exception e) {
            Log.e(TAG, "Erro limpando dados locais nativos da conta", e);
            call.reject("Não foi possível limpar os dados locais nativos", e);
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception overlaySettingsError) {
            Intent appDetailsIntent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName())
            );
            appDetailsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(appDetailsIntent);
                call.resolve();
            } catch (Exception appDetailsError) {
                call.reject("Não foi possível abrir as configurações de sobreposição", overlaySettingsError);
            }
        }
    }





    @PluginMethod
    public void requestOverlayPermission(
            PluginCall call
    ) {


        if(
            Settings.canDrawOverlays(
                    getContext()
            )
        ) {


            JSObject ret =
                    new JSObject();


            ret.put(
                    "granted",
                    true
            );


            call.resolve(ret);


            return;
        }



        Intent intent =
                new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse(
                                "package:"
                                +
                                getContext()
                                .getPackageName()
                        )
                );



        intent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
        );


        try {
            getContext().startActivity(intent);
        } catch (Exception overlaySettingsError) {
            Intent appDetailsIntent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName())
            );
            appDetailsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(appDetailsIntent);
            } catch (Exception appDetailsError) {
                call.reject("Não foi possível abrir a permissão de sobreposição", overlaySettingsError);
                return;
            }
        }



        JSObject ret =
                new JSObject();


        ret.put(
                "granted",
                false
        );


        call.resolve(ret);

    }



@PluginMethod
public void showUberOverlay(
        PluginCall call
) {

    try {


        if(
            !Settings.canDrawOverlays(
                    getContext()
            )
        ) {

            call.reject(
                    "Permissão de overlay não concedida"
            );

            return;
        }



        JSObject trip =
                call.getData();



        if(trip == null) {

            call.reject(
                    "Dados da corrida não recebidos"
            );

            return;
        }



        Intent intent =
        new Intent(
                getContext(),
                UberOverlayService.class
        );



        intent.putExtra(
                "trip",
                trip.toString()
        );



        getContext()
                .startService(
                        intent
                );



        Log.d(
                TAG,
                "Solicitado overlay Uber"
        );



        call.resolve();



    } catch(Exception e) {


        Log.e(
                TAG,
                "Erro iniciando overlay Uber",
                e
        );


        call.reject(
                "Erro iniciando overlay Uber: "
                +
                e.getMessage()
        );

    }
}

@PluginMethod
public void setCostPerKm(PluginCall call) {
    try {
        Double cost = call.getDouble("costPerKm");
        String token = call.getString("token");

        if (cost != null && cost > 0) {
            VehicleCostHelper.saveCostPerKm(getContext(), cost);
        }
        if (token != null && !token.trim().isEmpty()) {
            VehicleCostHelper.saveAuthToken(getContext(), token);
        }

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("costPerKm", VehicleCostHelper.getCostPerKm(getContext()));
        call.resolve(ret);
    } catch (Exception e) {
        Log.e(TAG, "Erro salvando custo por km", e);
        call.reject("Erro salvando custo por km: " + e.getMessage());
    }
}

@PluginMethod
public void getCostPerKm(PluginCall call) {
    try {
        double cost = VehicleCostHelper.getCostPerKm(getContext());
        JSObject ret = new JSObject();
        ret.put("costPerKm", cost);
        call.resolve(ret);
    } catch (Exception e) {
        call.reject("Erro obtendo custo por km: " + e.getMessage());
    }
}



@PluginMethod
public void hideUberOverlay(
        PluginCall call
) {

    try {


        Intent intent =
        new Intent(
                getContext(),
                UberOverlayService.class
        );


        intent.setAction(
                "HIDE_OVERLAY"
        );



        getContext()
                .startService(
                        intent
                );



        call.resolve();



    } catch(Exception e) {


        Log.e(
                TAG,
                "Erro removendo overlay Uber",
                e
        );


        call.reject(
                "Erro removendo overlay Uber"
        );

    }
}



    @PluginMethod
    public void showOverlay(
            PluginCall call
    ) {


        try {


            if(
                !Settings.canDrawOverlays(
                        getContext()
                )
            ) {


                call.reject(
                        "Permissão de overlay não concedida"
                );


                return;
            }



            Intent intent =
                    new Intent(
                            getContext(),
                            OverlayService.class
                    );



            getContext()
                    .stopService(intent);



            getContext()
                    .startService(intent);



            call.resolve();



        } catch(Exception e) {


            Log.e(
                    "OVERLAY_ERROR",
                    "Erro ao iniciar overlay",
                    e
            );


            call.reject(
                    "Erro: "
                    +
                    e.getMessage()
            );
        }
    }





    @PluginMethod
    public void hideOverlay(
            PluginCall call
    ) {


        try {


            Intent intent =
                    new Intent(
                            getContext(),
                            OverlayService.class
                    );


            getContext()
                    .stopService(intent);



            call.resolve();



        } catch(Exception e) {


            Log.e(
                    "OVERLAY_ERROR",
                    "Erro ao parar overlay",
                    e
            );


            call.reject(
                    "Erro: "
                    +
                    e.getMessage()
            );
        }
    }


    @PluginMethod
    public void isOverlayActive(PluginCall call) {
        OverlayService overlayService = OverlayService.getInstance();
        JSObject result = new JSObject();
        result.put(
                "active",
                overlayService != null && overlayService.isSpeedOverlayActive()
        );
        call.resolve(result);
    }





    @Override
    protected void handleOnDestroy() {

        if (uberTripReceiver != null) {

    try {

        getContext().unregisterReceiver(
                uberTripReceiver
        );

    } catch (Exception ignored) {
    }
}

        super.handleOnDestroy();



        if(
            locationRepository != null
            &&
            locationObserver != null
        ) {


            getActivity()
            .runOnUiThread(() ->

                locationRepository
                .getLocationData()
                .removeObserver(
                        locationObserver
                )

            );

        }
    }
}
