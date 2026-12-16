# Keystore Atomix TV

Assinatura fixa para o APK de sideload (Fire TV / Android TV).

Sem esta chave estável, cada build do GitHub Actions geraria um APK
“incompatível” e a atualização dentro do app falharia.

Senha e alias estão em `app/build.gradle.kts` (uso doméstico / open source).
Não é a chave da Play Store.
