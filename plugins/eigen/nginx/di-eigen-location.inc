location = /di-eigen { return 308 /di-eigen/; }
location = /di-eigen/prepare { return 404; }
location ^~ /di-eigen/editor/ { return 404; }
location ^~ /di-eigen/ {
    rewrite ^/di-eigen(/api/ws/collab/[A-Za-z0-9_-]+/default/[A-Za-z0-9_-]+)/$ $1 break;
    proxy_pass https://10.230.89.12:3203/;
    proxy_http_version 1.1;
    proxy_ssl_verify on;
    proxy_ssl_trusted_certificate /etc/nginx/conf.d/di-eigen-ca.pem;
    proxy_ssl_name 10.230.89.12;
    proxy_ssl_server_name on;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $di_eigen_connection;
    proxy_set_header Cookie "di_eigen_grant=$cookie_di_eigen_grant";
    proxy_set_header Authorization "";
    proxy_set_header X-DI-Editor-Proof "";
    proxy_set_header X-DI-Import-Proof "";
    proxy_set_header X-DI-Native-Proof "";
    proxy_set_header X-DI-Editor-Internal "";
    proxy_set_header X-DI-Existing-Required "";
    proxy_hide_header Set-Cookie;
    proxy_buffering off;
    proxy_read_timeout 180s;
    proxy_send_timeout 180s;
    proxy_next_upstream off;
    client_max_body_size 10m;
}
