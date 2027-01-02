<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Service;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\App\IAppManager;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\EmptyContentSecurityPolicy;
use OCP\AppFramework\Http\FeaturePolicy;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\L10N\IFactory;

/**
 * The app itself: its index.html, with what it has to know of this server and the policy that says what it may load.
 * What differs per app is in AppInfo/Application.php; this file is the same in every app (npm run common).
 */
class Frame {
	/** A path that the route of the data files takes, to find out the address before it. */
	private const SAMPLE = 'a/b.json';

	public function __construct(
		private IAppManager $apps,
		private IURLGenerator $urls,
		private IFactory $languages,
	) {
	}

	/** @param array<string, string> $more for ui/common/host.js, besides what is always there */
	public function page(IUser $user, array $more = []): DataDisplayResponse {
		$web = $this->apps->getAppWebPath(Application::APP_ID) . '/web/' . $this->version() . '/';
		$host = $more + array_map(fn (array $route): string => $this->urls->linkToRoute(...$route), Application::ROUTES) + [
			'uid' => $user->getUID(),
			'dav' => $this->urls->getWebroot() . '/remote.php/dav',
			'data' => str_replace(self::SAMPLE, '', $this->urls->linkToRoute(Application::APP_ID . '.page.data', ['version' => $this->version(), 'path' => self::SAMPLE])),
			'web' => $web,
			'files' => $this->urls->linkToRoute('files.view.index'),
			'show' => $this->urls->getWebroot() . '/index.php/f/',
			'share' => Application::SHARE,
			'lang' => $this->languages->getUserLanguage($user),
		];
		$html = (string)file_get_contents($this->folder() . '/' . Application::HOME . '/index.html');
		$attribute = static fn (string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
		$html = str_replace('{base}', $attribute($web . Application::HOME . '/'), $html);
		$html = str_replace('<head>', '<head><meta name="nextcloud" content="' . $attribute(json_encode($host, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)) . '">', $html);
		$response = new DataDisplayResponse($html, 200, ['Content-Type' => 'text/html; charset=utf-8']);
		// Scripts of this server, and the import map by its hash; of other hosts only what Application.php names.
		$csp = new EmptyContentSecurityPolicy();
		$csp->addAllowedScriptDomain("'self'");
		if (preg_match('/<script type="importmap">(.*?)<\/script>/s', $html, $map)) {
			$csp->addAllowedScriptDomain("'sha256-" . base64_encode(hash('sha256', $map[1], true)) . "'");
		}
		if (Application::LIBRARIES !== []) { // those start workers and WebAssembly of their own
			$csp->addAllowedScriptDomain('blob:')->allowEvalWasm(true);
			$csp->addAllowedWorkerSrcDomain("'self'")->addAllowedWorkerSrcDomain('blob:');
			foreach (Application::LIBRARIES as $library) {
				$csp->addAllowedScriptDomain($library)->addAllowedWorkerSrcDomain($library);
			}
		}
		$csp->addAllowedStyleDomain("'self'")->allowInlineStyle(true);
		$csp->addAllowedImageDomain("'self'")->addAllowedImageDomain('data:')->addAllowedImageDomain('blob:');
		$csp->addAllowedConnectDomain("'self'")->addAllowedConnectDomain('data:')->addAllowedConnectDomain('blob:');
		foreach (Application::CONNECT as $address) {
			$csp->addAllowedConnectDomain($address);
		}
		$csp->addAllowedFrameAncestorDomain("'self'");
		$csp->addAllowedFormActionDomain("'self'");
		$response->setContentSecurityPolicy($csp);
		$response->setFeaturePolicy($this->features());
		return $response;
	}

	/** The folder has the version in its name: browsers may keep its files for months. */
	public function version(): string {
		return trim((string)file_get_contents($this->apps->getAppPath(Application::APP_ID) . '/web/current'));
	}

	public function folder(): string {
		return $this->apps->getAppPath(Application::APP_ID) . '/web/' . $this->version();
	}

	/** An app that asks the browser for the position ("Use my place") may do so; the position stays in the browser. */
	public function features(): FeaturePolicy {
		$policy = new FeaturePolicy();
		if (Application::PLACE) {
			$policy->addAllowedGeoLocationDomain("'self'");
		}
		return $policy;
	}
}
