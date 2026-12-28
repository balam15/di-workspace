# Include inside existing server_name repo.maybank.co.id block ONLY.
location = /di-inventory {
    include /etc/nginx/conf.d/di-inventory-proxy.inc;
}
location ^~ /di-inventory/ {
    include /etc/nginx/conf.d/di-inventory-proxy.inc;
}
location = /di-drawio {
    return 308 /di-drawio/;
}
location ^~ /di-drawio/ {
    # Strip prefix because plugin serves static assets at its internal root.
    proxy_pass http://di_drawio_backend/;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header Cookie "";
    proxy_set_header Authorization "";
    proxy_hide_header Set-Cookie;
    proxy_hide_header Server;
    proxy_redirect off;
    proxy_connect_timeout 3s;
    proxy_read_timeout 30s;
    proxy_next_upstream error timeout http_502 http_503 http_504;
    proxy_next_upstream_tries 2;
    limit_except GET HEAD { deny all; }
}
