import { NextResponse } from 'next/server';

export async function GET(req: Request) {
  const host = req.headers.get('host') || 'tolee.in';
  const protocol = host.includes('localhost') ? 'http' : 'https';
  const baseUrl = `${protocol}://${host}`;

  return NextResponse.json({
    environment: {
      home_url: baseUrl,
      site_url: baseUrl,
      version: '8.5.0',
      log_directory: '/tmp/',
      log_directory_writable: true,
      wp_version: '6.4.3',
      wp_multisite: false,
      wp_memory_limit: 268435456,
      wp_debug_mode: false,
      wp_cron: true,
      language: 'en_US',
      server_info: 'Next.js/Node.js',
      php_version: '8.2.0',
      php_post_max_size: 67108864,
      php_max_execution_time: 300,
      php_max_input_vars: 1000,
      curl_version: '7.81.0',
      suhosin_installed: false,
      max_upload_size: 67108864,
      mysql_version: '8.0.35',
      default_timezone: 'Asia/Kolkata',
      fsockopen_or_curl_enabled: true,
      soapclient_enabled: true,
      domdocument_enabled: true,
      gzip_enabled: true,
      mbstring_enabled: true
    },
    database: {
      wc_database_version: '8.5.0',
      database_prefix: 'wp_',
      maxmind_geoip_database: ''
    },
    active_plugins: [
      {
        plugin: 'woocommerce/woocommerce.php',
        name: 'WooCommerce',
        version: '8.5.0',
        url: 'https://woocommerce.com/',
        author_name: 'Automattic',
        author_url: 'https://woocommerce.com'
      }
    ],
    theme: {
      name: 'Tolee Modern Theme',
      version: '1.0.0',
      author_url: 'https://tolee.in',
      is_child_theme: false,
      has_woocommerce_support: true
    },
    settings: {
      api_enabled: true,
      force_ssl: true,
      currency: 'INR',
      currency_symbol: '₹',
      currency_position: 'left',
      thousand_separator: ',',
      decimal_separator: '.',
      number_of_decimals: 2,
      geolocation_enabled: false,
      taxonomies: []
    },
    security: {
      secure_connection: true,
      hide_errors: true
    },
    pages: []
  }, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-WC-Webhook-Source'
    }
  });
}
