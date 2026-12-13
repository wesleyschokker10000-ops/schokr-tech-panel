# kotlinx.serialization — keep generated serializers.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**

-keepclassmembers class **$$serializer { *; }
-keepclasseswithmembers class altare.console.data.model.** {
    *** Companion;
}
-keep,includedescriptorclasses class altare.console.data.model.**$$serializer { *; }
-keepclassmembers @kotlinx.serialization.Serializable class altare.console.data.model.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}

# Retrofit / OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn retrofit2.**
-keepattributes Signature, Exceptions, InnerClasses, EnclosingMethod

-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation

# R8 (AGP 8 "full mode") strips generic signatures off obfuscated interfaces, so Retrofit
# resolves a service method's return type to java.lang.Object → "Unable to create converter
# for class java.lang.Object for method …". Keep every interface that declares Retrofit
# HTTP-annotated methods, with those methods (and thus their generic signatures) intact.
-if interface * { @retrofit2.http.* <methods>; }
-keep,allowobfuscation interface <1>
-keepclassmembers,allowobfuscation interface * {
    @retrofit2.http.* <methods>;
}
