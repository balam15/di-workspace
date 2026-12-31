# ONLYOFFICE virtual path. No other Nexus or Main App locations are changed.
location = /di-office { return 308 /di-office/; }
location = /di-office/command { return 404; }
location = /di-office/coauthoring/CommandService.ashx { return 404; }
location = /di-office/ConvertService.ashx { return 404; }
location = /di-office/converter { return 404; }
location = /di-office/docbuilder { return 404; }
location ^~ /di-office/example/ { return 404; }
location ^~ /di-office/ {
    proxy_pass https://10.230.89.12:3204/;
    proxy_http_version 1.1;
    proxy_ssl_verify on;
    proxy_ssl_trusted_certificate /etc/nginx/conf.d/di-office-ca.pem;
    proxy_ssl_name 10.230.89.12;
    proxy_ssl_server_name on;
    proxy_set_header Host repo.maybank.co.id;
    proxy_set_header X-Forwarded-Host repo.maybank.co.id/di-office;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $di_office_connection;
    proxy_buffering off;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
    proxy_next_upstream off;
    client_max_body_size 25m;
    access_log off;
}
