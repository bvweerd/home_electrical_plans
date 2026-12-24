<?php

declare(strict_types=1);

namespace OCA\HomeElectricalPlans\Direct;

use OCA\HomeElectricalPlans\AppInfo\Application;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Config\IUserConfig;
use OCP\IUser;
use OCP\IUserManager;
use OCP\Security\ISecureRandom;

/**
 * Keys for pages without a session. A key is for one user and one file, and holds for the plans in the folder of that file, until
 * it was not used for half a day. Only its hash is kept.
 */
class Keys {
	private const FOR = 12 * 3600, PREFIX = 'key-';

	public function __construct(
		private IUserConfig $config,
		private IUserManager $users,
		private ISecureRandom $random,
		private ITimeFactory $time,
	) {
	}

	public function give(string $uid, int $file): string {
		foreach ($this->config->getKeys($uid, Application::APP_ID) as $name) {
			if (str_starts_with($name, self::PREFIX) && !$this->holds($this->config->getValueArray($uid, Application::APP_ID, $name, [], true))) {
				$this->config->deleteUserConfig($uid, Application::APP_ID, $name);
			}
		}
		$key = $this->random->generate(64, ISecureRandom::CHAR_ALPHANUMERIC);
		$this->keep($uid, $this->name($key), $file);
		return $key;
	}

	/** @return array{IUser, int}|null whose key this is, and for which file */
	public function find(string $key): ?array {
		$name = $this->name($key);
		foreach ($this->config->getValuesByUsers(Application::APP_ID, $name) as $uid => $value) {
			$value = is_array($value) ? $value : json_decode((string)$value, true);
			$user = $this->users->get((string)$uid);
			if (!is_array($value) || $user === null || !$user->isEnabled() || !$this->holds($value)) {
				return null;
			}
			if ($value['time'] < $this->time->getTime() - 600) {
				$this->keep((string)$uid, $name, $value['file']);
			}
			return [$user, $value['file']];
		}
		return null;
	}

	private function keep(string $uid, string $name, int $file): void {
		$this->config->setValueArray($uid, Application::APP_ID, $name, ['file' => $file, 'time' => $this->time->getTime()], true);
	}

	private function holds(array $value): bool {
		return is_int($value['file'] ?? null) && is_int($value['time'] ?? null) && $value['time'] > $this->time->getTime() - self::FOR;
	}

	private function name(string $key): string {
		return self::PREFIX . substr(hash('sha256', $key), 0, 56);
	}
}
