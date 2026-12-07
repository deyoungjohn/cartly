# Deployment Notes

## Stack
- Web service (`deploy/docker-compose.vps.yml`, port `34180`)
- PostgreSQL 16 (internal Docker network)
- Dual local node containers (`deploy/lightsail-fnn-setup.sh`)

## Commands

```bash
# App stack
bash deploy/lightsail-setup.sh --install
bash deploy/lightsail-setup.sh --update
bash deploy/lightsail-setup.sh --status

# Node containers
bash deploy/lightsail-fnn-setup.sh --init
bash deploy/lightsail-fnn-setup.sh --status
```
