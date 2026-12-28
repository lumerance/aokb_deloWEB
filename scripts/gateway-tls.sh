#!/bin/sh
set -eu
cd /etc/delo-tls
if [ ! -e fullchain.pem ] && [ ! -e privkey.pem ]; then
    umask 077
    openssl req -x509 -newkey rsa:3072 -nodes -days 90 -subj /CN=localhost \
        -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
        -keyout privkey.pem -out fullchain.pem
fi
