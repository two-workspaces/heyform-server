FROM heyform/community-edition:v3.0.8
COPY railway/start.mjs /opt/railway/start.mjs
ENTRYPOINT ["node", "/opt/railway/start.mjs"]
