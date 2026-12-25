#!/usr/bin/env bash
# Builds pydantic-core for Android: it is compiled Rust, and neither PyPI nor
# Chaquopy's index has an Android build. Usage: build-pydantic-core.sh ABI OUT
#   ABI: arm64-v8a | x86_64      OUT: folder for the wheel
set -euo pipefail
ABI=$1; OUT=$(realpath -m "$2"); mkdir -p "$OUT"
CORE=2.46.5         # the version pydantic 2.13.5 requires
PY=3.12; TARGET_PY=3.12.7-1; API=24
case $ABI in
  arm64-v8a) RUST=aarch64-linux-android ;;
  x86_64)    RUST=x86_64-linux-android ;;
esac
WORK=$(mktemp -d); cd "$WORK"

# Android's libpython, to link against, from Chaquopy's own build of Python.
curl -sfL -o target.zip "https://repo1.maven.org/maven2/com/chaquo/python/target/$TARGET_PY/target-$TARGET_PY-$ABI.zip"
unzip -q target.zip -d target
LIB=$(dirname "$(find target -name "libpython$PY.so" | head -1)")
echo "libpython in $LIB"

cat > pyo3.cfg <<CFG
implementation=CPython
version=$PY
shared=true
abi3=false
lib_name=python$PY
lib_dir=$WORK/$LIB
pointer_width=64
build_flags=
suppress_build_script_link_lines=false
CFG

rustup target add "$RUST"
NDK_BIN=$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin
UPPER=$(echo "$RUST" | tr 'a-z-' 'A-Z_')
export "CARGO_TARGET_${UPPER}_LINKER=$NDK_BIN/$RUST$API-clang"
export "CC_${RUST//-/_}=$NDK_BIN/$RUST$API-clang"
export "AR_${RUST//-/_}=$NDK_BIN/llvm-ar"
export PYO3_CONFIG_FILE=$WORK/pyo3.cfg PYO3_CROSS=1

pip download -q --no-deps --no-binary :all: "pydantic-core==$CORE" -d src
tar xzf src/pydantic_core-$CORE.tar.gz
cd pydantic_core-$CORE
maturin build --release --target "$RUST" --out dist

# maturin names the module for desktop Linux (…-linux-gnu.so), which Android's
# Python does not look for. Plain ".so" is a suffix every CPython accepts.
python -m wheel unpack dist/*.whl -d unpacked
SO=$(find unpacked -name "_pydantic_core*.so")
mv "$SO" "$(dirname "$SO")/_pydantic_core.so"
find unpacked -name "*.so"
mkdir repacked && python -m wheel pack unpacked/pydantic_core-$CORE -d repacked

# Chaquopy installs wheels tagged android_21_<abi>, like those in its index.
python -m wheel tags --remove --python-tag cp312 --abi-tag cp312 \
  --platform-tag "android_21_${ABI//-/_}" repacked/*.whl
cp repacked/*android_21*.whl "$OUT/"
ls -l "$OUT"
