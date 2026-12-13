# Nexus-Schokr adaptive Java installer
# The install container starts on Java 25. Older Minecraft installers use a
# matching temporary JDK; nothing is added to the server's persistent files.
command -v curl >/dev/null || { apt-get update && apt-get install -y curl ca-certificates; } || exit 1
ALTARE_MC_VERSION="${MC_VERSION:-${MINECRAFT_VERSION:-latest}}"
ALTARE_JAVA_VERSION=25
if [[ "$ALTARE_MC_VERSION" =~ ^1\.([0-9]+)(\.([0-9]+))? ]]; then
    ALTARE_MC_MINOR="${BASH_REMATCH[1]}"
    ALTARE_MC_PATCH="${BASH_REMATCH[3]:-0}"
    if (( ALTARE_MC_MINOR >= 21 || (ALTARE_MC_MINOR == 20 && ALTARE_MC_PATCH >= 5) )); then
        ALTARE_JAVA_VERSION=21
    elif (( ALTARE_MC_MINOR >= 17 )); then
        ALTARE_JAVA_VERSION=17
    else
        ALTARE_JAVA_VERSION=8
    fi
fi
if [[ "$ALTARE_JAVA_VERSION" != 25 ]]; then
    command -v curl >/dev/null || { apt-get update && apt-get install -y curl ca-certificates; } || exit 1
    ALTARE_JAVA_ARCH=x64
    [[ "$(uname -m)" == aarch64 ]] && ALTARE_JAVA_ARCH=aarch64
    ALTARE_JAVA_TMP="$(mktemp -d /tmp/altare-installer-java.XXXXXX)" || exit 1
    curl --fail --location --retry 2 --max-time 240 \
        "https://api.adoptium.net/v3/binary/latest/${ALTARE_JAVA_VERSION}/ga/linux/${ALTARE_JAVA_ARCH}/jdk/hotspot/normal/eclipse" \
        --output "$ALTARE_JAVA_TMP/jdk.tar.gz" || exit 1
    mkdir "$ALTARE_JAVA_TMP/jdk" || exit 1
    tar -xzf "$ALTARE_JAVA_TMP/jdk.tar.gz" --strip-components=1 -C "$ALTARE_JAVA_TMP/jdk" || exit 1
    export JAVA_HOME="$ALTARE_JAVA_TMP/jdk"
    export PATH="$JAVA_HOME/bin:$PATH"
fi
java -version || exit 1
# Nexus-Schokr adaptive Java installer end
