# Datos de seguridad

`compromised-passwords.txt.gz`: contraseñas comunes o filtradas de 12 a 64 caracteres, en
minúsculas, una por renglón (SEC-008, NIST SP 800-63B §3.1.1.2). Origen: SecLists
(`Passwords/Common-Credentials/10k-most-common.txt`,
`xato-net-10-million-passwords-1000000.txt` y
`Language-Specific/Spanish_common-usernames-and-passwords.txt`, licencia MIT; ~204 000 entradas), filtradas a
≥ 12 caracteres porque las más cortas ya se rechazan por longitud.

Regenerar:
```bash
cat 10k-most-common.txt xato-net-10-million-passwords-1000000.txt Spanish_common-usernames-and-passwords.txt | tr -d '\r' \
  | awk 'length($0)>=12 && length($0)<=64' | tr 'A-ZÁÉÍÓÚÑ' 'a-záéíóúñ' | sort -u \
  | gzip -9 > compromised-passwords.txt.gz
```
